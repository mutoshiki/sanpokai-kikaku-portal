const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../apps-script/form-maker-worker/Code.js'), 'utf8');
const organizer = { name: '山本 直人', studentId: 'TEST-0001', grade: '3年', department: '架空学部', lineName: 'やまもと', canDrive: false, carModel: '', capacity: '', carNotes: '', notes: '' };
function fixture() {
  let journal = {}; let submissions = 0; const responses = [];
  const utilities = { DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' }, computeDigest: (_, s) => [...crypto.createHash('sha256').update(s).digest()], base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url') };
  const context = { Utilities: utilities, FormApp: { ItemType: { TEXT: 'TEXT', PARAGRAPH_TEXT: 'PARAGRAPH_TEXT', MULTIPLE_CHOICE: 'MULTIPLE_CHOICE' } } };
  vm.createContext(context); vm.runInContext(source, context);
  context.formMakerReadCreationJournal_ = () => journal;
  context.formMakerWriteCreationJournal_ = (_u,_j,data) => (journal={...journal,...data});
  const titles = ['氏名','学籍番号','学年','学部・学科','LINEの表示名','車出しはできますか？','車種','運転者を除いて何人乗せられますか？','車についての備考','自由記述'];
  const items = titles.map(title => ({ getTitle: () => title, getType: () => 'TEXT', asTextItem() { return this; }, createResponse: value => ({ getItem: () => ({ getTitle: () => title }), getResponse: () => value }) }));
  const form = { getPublishedUrl:()=> 'https://docs.google.com/forms/d/e/TESTFORM/viewform', getTitle:()=> '架空企画', getResponses: () => responses, getItems: () => items, createResponse: () => { const answers = []; return { withItemResponse(item) { answers.push(item); return this; }, submit() { submissions++; const response = { getId: () => 'response-organizer', getItemResponses: () => answers, getTimestamp:()=>new Date(1000) }; responses.push(response); return response; } }; } };
  context.FormApp.openById = () => form;
  const job = { uid: 'test-owner', jobId: 'test-job', input: { organizer } };
  return { context, form, job, responses, journal: () => journal, submissions: () => submissions };
}
test('actual worker creates an ordinary response once and recovers a failed checkpoint', () => {
  const f=fixture();const original=f.context.formMakerWriteCreationJournal_;
  f.context.formMakerWriteCreationJournal_=(u,j,data)=>{if(data.organizerResponseId)throw Error('checkpoint failed');return original(u,j,data);};
  assert.throws(()=>f.context.formMakerEnsureOrganizerResponse_(f.job,f.form),/checkpoint failed/);
  f.context.formMakerWriteCreationJournal_=original;
  const meta=f.context.formMakerEnsureOrganizerResponse_(f.job,f.form);
  assert.equal(meta.organizerResponseId,'response-organizer');
  assert.equal(meta.organizerStudentHash,crypto.createHash('sha256').update('TEST-0001').digest('hex'));
  f.context.formMakerEnsureOrganizerResponse_(f.job,f.form);assert.equal(f.submissions(),1);
  assert.equal(f.responses[0].getItemResponses().find(x=>x.getItem().getTitle()==='氏名').getResponse(),organizer.name);
});
test('uncertain submission is not replayed and optional absence is a no-op',()=>{
  const f=fixture();assert.equal(f.context.formMakerEnsureOrganizerResponse_({input:{}},f.form),null);
  f.context.formMakerWriteCreationJournal_('','',{organizerStage:'submitting'});
  assert.throws(()=>f.context.formMakerEnsureOrganizerResponse_(f.job,f.form),/organizer_response_outcome_unknown/);
  assert.equal(f.submissions(),0);
});

for (const savedBeforeError of [false,true]) test(`full worker reconciles a successful submission after checkpoint failure (saved=${savedBeforeError})`,()=>{
  const f=fixture();let runs=0,registered=0,failOnce=true;
  const original=f.context.formMakerWriteCreationJournal_;
  original('','',{stage:'form_configured',formId:'TESTFORM'});
  f.context.formMakerWriteCreationJournal_=(u,j,data)=>{if(data.organizerResponseId&&failOnce){failOnce=false;if(savedBeforeError)original(u,j,data);throw Error('transient checkpoint');}return original(u,j,data);};
  f.context.formMakerRecoverFormFromJournal_=()=>f.form;
  f.context.formMakerFinishJob_=()=>true;
  f.context.formMakerPartialResult_=()=>({stepResults:{organizer:'unknown',sync:'unknown'}});
  f.context.formMakerRunCreationSteps_=job=>{runs++;const identity=f.context.formMakerEnsureOrganizerResponse_(job,f.form);assert.equal(identity.organizerResponseId,'response-organizer');registered++;return{stepResults:{organizer:'completed',sync:'completed'}};};
  assert.equal(f.context.formMakerProcessJob_(f.job).state,'completed');
  assert.equal(f.context.formMakerProcessJob_(f.job).state,'completed');
  assert.equal(f.submissions(),1);assert.equal(runs,2);assert.equal(registered,1);
  assert.equal(f.journal().organizerResponseId,'response-organizer');
});

test('full worker leaves uncertain organizer submission partial without a second external submission',()=>{
  const f=fixture();let attempts=0;
  f.form.createResponse=()=>({withItemResponse(){return this;},submit(){attempts++;throw Error('unknown submit outcome');}});
  f.context.formMakerWriteCreationJournal_('','',{stage:'form_configured',formId:'TESTFORM'});
  f.context.formMakerRecoverFormFromJournal_=()=>f.form;
  f.context.formMakerFinishJob_=()=>true;
  f.context.formMakerPartialResult_=()=>({stepResults:{organizer:'unknown',sync:'unknown'}});
  f.context.formMakerRunCreationSteps_=job=>{f.context.formMakerEnsureOrganizerResponse_(job,f.form);throw Error('should not proceed');};
  assert.equal(f.context.formMakerProcessJob_(f.job).state,'partial');
  assert.equal(f.context.formMakerProcessJob_(f.job).state,'partial');
  assert.equal(attempts,1);assert.equal(f.journal().organizerStage,'submitting');
});
test('client and deployed worker validate and hash the same bounded request', async()=>{
  const f=fixture();const {canonicalInput}=await import('../packages/form-maker/src/form-maker-session.js');
  const input={...canonicalInput({planName:'日帰り登山',editorEmail:'editor@example.invalid',organizer,targetRoomId:'ORGROOM1',targetRoomJobId:'a'.repeat(32),targetRoomCapability:'h_'+'a'.repeat(64)}),handoffTokenHash:'b'.repeat(64),targetRoomCapabilityHash:'c'.repeat(64)};
  delete input.targetRoomJobId;delete input.targetRoomCapability;
  assert.equal(f.context.formMakerValidateInput_(input,2),true);
  assert.equal(f.context.formMakerInputHash_(input),crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex'));
  for(const extra of [{studentId:''},{grade:'5年'},{capacity:true,canDrive:true,carModel:'車'},{name:'x'.repeat(121)},{name:'a\0b'},{unknown:'not allowed'}]) assert.equal(f.context.formMakerValidateOrganizer_({...organizer,...extra}),false);
});
test('full and incremental snapshots and CSV use one latest organizer identity without leaking private answers',()=>{
  const f=fixture();const now=Date.now();let saved;
  const metadata={formId:'TESTFORM',projectId:'ORGROOM1',planName:'架空企画',organizerResponseId:'original-id',organizerStudentHash:crypto.createHash('sha256').update('TEST-0001').digest('hex')};
  const response=(id,name,studentId,time)=>({getId:()=>id,getTimestamp:()=>new Date(time),getItemResponses:()=>Object.entries({'氏名':name,'学籍番号':studentId,'学年':'3年','LINEの表示名':'非公開LINE','自由記述':'非公開連絡'}).map(([title,value])=>({getItem:()=>({getTitle:()=>title}),getResponse:()=>value}))});
  const old=response('original-id','企画者 旧名','TEST-0001',now-2000),latest=response('new-id','企画者 新名','TEST-0001',now-1000),other=response('other-id','企画者 新名','TEST-0002',now-500);
  f.responses.push(latest,old,other);
  f.context.readManagedFormImport_=()=>metadata;f.context.writeManagedFormImport_=value=>Object.assign(metadata,value);
  f.context.firebasePatchJson_=(_path,value)=>{saved=value;};f.context.firebaseGetJson_=()=>({value:saved});
  f.context.syncManagedFormImportById_('TESTFORM','test-token',true,true);
  const key=f.context.responseParticipantKey_('original-id');
  assert.equal(saved.responseCount,2);assert.equal(saved.applicants[key].name,'企画者 新名');assert.equal(saved.applicants[key].isOrganizer,true);
  assert.equal(Object.values(saved.applicants).filter(x=>x.isOrganizer).length,1);
  assert.equal(JSON.stringify(saved).includes('TEST-0001'),false);assert.equal(JSON.stringify(saved).includes('非公開'),false);
  f.responses.splice(0,f.responses.length,other);metadata.lastApplicantsHash='force';
  f.context.syncManagedFormImportById_('TESTFORM','test-token',false,true);assert.equal(saved.applicants[key].isOrganizer,true);
  const csv=f.context.formMakerSelectHandoffResponses_([latest,old],key,metadata);
  assert.equal(csv.length,1);assert.equal(csv[0].name,'企画者 新名');assert.equal(csv[0].studentId,'TEST-0001');
});
