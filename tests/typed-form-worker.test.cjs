const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../apps-script/form-maker-worker/Code.js'), 'utf8');
const createWorker = (globals = {}) => {
  const context = vm.createContext(globals);
  vm.runInContext(source, context);
  return context;
};

function typedFormFixture() {
  let nextId = 0;
  const item = (type) => ({
    getId: (() => { const id = ++nextId; return () => id; })(),
    getType: () => type,
    getTitle() { return this.title; },
    createChoice: (value, page) => ({ value, page }),
    setTitle(title) { this.title = title; return this; },
    setHelpText(helpText) { this.helpText = helpText; return this; },
    setChoiceValues(values) { this.values = values; return this; },
    setChoices(choices) { this.choices = choices; return this; },
    setRequired(required) { this.required = required; return this; },
    setValidation(pattern) { this.pattern = pattern; return this; },
  });
  const items = [item('FILE_UPLOAD').setTitle('LINEのQRコード')];
  const add = (type) => () => {
    const next = item(type);
    items.push(next);
    return next;
  };
  const form = {
    getId: () => 'copy',
    getItems: () => items.slice(),
    moveItem(qr, index) {
      items.splice(items.indexOf(qr), 1);
      items.splice(index, 0, qr);
    },
    addTextItem: add('TEXT'),
    addMultipleChoiceItem: add('MULTIPLE_CHOICE'),
    addPageBreakItem: add('PAGE_BREAK'),
    addCheckboxItem: add('CHECKBOX'),
    addParagraphTextItem: add('PARAGRAPH_TEXT'),
    setAcceptingResponses(accepting) { this.accepting = accepting; },
    setTitle(title) { this.title = title; },
    setDescription(description) { this.description = description; },
    setConfirmationMessage() {},
    setShuffleQuestions() {},
    setPublishingSummary() {},
    supportsAdvancedResponderPermissions: () => true,
    isPublished() { return this.published; },
    setPublished(published) { this.published = published; },
  };
  const forms = {
    ItemType: { FILE_UPLOAD: 'FILE_UPLOAD' },
    createTextValidation: () => ({
      requireTextMatchesPattern(pattern) { this.pattern = pattern; return this; },
      setHelpText() { return this; },
      build() { return this.pattern; },
    }),
  };
  const drive = {
    Access: { PRIVATE: 'PRIVATE' },
    getFolderById: () => ({ getSharingAccess: () => 'PRIVATE', getEditors: () => [], getViewers: () => [] }),
    getFileById: () => ({ setName() {} }),
  };
  const worker = createWorker({ FormApp: forms, DriveApp: drive });
  worker.formMakerReadQrUpload_ = () => ({ folderId: 'copy-folder' });
  return { form, items, worker };
}

test('official form types build the ordered shared questions and branch past excluded sections', () => {
  for (const [eventType, label, eventTitles] of [
    ['hike', '登山', ['登山経験', '体力への自信']],
    ['ski', 'スキー', ['滑走種目', '滑走レベル', 'レンタル品は必要ですか？', 'レンタル希望']],
    ['outing', 'お出かけ', []],
  ]) {
    const { form, items, worker } = typedFormFixture();
    const titles = () => items.filter((item) => item.getType() !== 'PAGE_BREAK').map((item) => item.title);
    worker.configureTypedApplicationForm_(form, { eventType, planName: '架空', deadline: '2026-12-30T21:00' }, { folderId: 'template-folder' });
    assert.equal(form.title, '【山歩会】架空' + label + '企画 応募フォーム');
    assert.match(form.description, /応募締切：2026年12月30日 21:00/);
    assert.equal(form.published, true);
    assert.equal(form.accepting, true);
    assert.deepEqual(titles(), [
      '氏名（フルネーム）', '学年', '所属キャンパス', 'LINEの表示名', 'LINEのQRコード',
      '車出しは可能ですか？', '乗車可能人数（運転手を含む）', ...eventTitles, 'その他・備考',
    ]);
    const byTitle = (title) => items.find((item) => item.title === title);
    const branches = (title) => Array.from(byTitle(title).choices, ({ value, page }) => [value, page.title]);
    assert.deepEqual(branches('車出しは可能ですか？'), [['可能', '車出しについて'], ['不可', '参加について']]);
    const seats = byTitle('乗車可能人数（運転手を含む）');
    assert.equal(seats.required, true);
    const pattern = new RegExp(seats.pattern);
    assert.ok(pattern.test('1') && pattern.test('10'));
    assert.ok(['0', '-1', '1.2', '1e3', ''].every((value) => !pattern.test(value)));
    if (eventType === 'ski') {
      assert.deepEqual(branches('レンタル品は必要ですか？'), [['必要', 'レンタルについて'], ['レンタル不要', '備考']]);
      assert.deepEqual(Array.from(byTitle('レンタル希望').values), ['板', 'ブーツ', 'ウェア']);
      assert.equal(byTitle('レンタル希望').required, true);
    }
  }
});

test('refuses to publish a copy pointing at the template upload folder', () => {
  const { form, items, worker } = typedFormFixture();
  assert.throws(() => worker.configureTypedApplicationForm_(form, {}, { folderId: 'copy-folder' }), /qr_template_invalid/);
  assert.equal(form.accepting, false);
  assert.equal(form.published, undefined);
  assert.equal(items.length, 1);
});

test('preserves a project name already ending in the ski and snowboard label', () => {
  const worker = createWorker();
  assert.equal(worker.formMakerTypedTitle_({ eventType: 'ski', planName: '白馬スキー・スノーボード企画' }),
    '【山歩会】白馬スキー・スノーボード企画 応募フォーム');
  assert.equal(worker.formMakerTypedTitle_({ eventType: 'hike', planName: '富士登山' }),
    '【山歩会】富士登山企画 応募フォーム');
});

test('partial recovery withholds URLs for incomplete or unpublished typed forms', () => {
  const worker = createWorker();
  const job = { input: { eventType: 'hike', planName: '架空' } };
  let published = false;
  let urlReads = 0;
  const form = {
    getId: () => 'form-id',
    getEditUrl: () => 'editor-url',
    isPublished: () => published,
    getPublishedUrl: () => { urlReads++; return 'respondent-url'; },
  };
  const complete = { stepResults: { form: 'completed' } };
  assert.equal(worker.formMakerPartialResult_(job, complete, form), null);
  published = true;
  assert.equal(worker.formMakerPartialResult_(job, { stepResults: { form: 'unknown' } }, form), null);
  assert.equal(urlReads, 0);
  assert.equal(worker.formMakerPartialResult_(job, complete, form).formUrl, 'respondent-url');
  published = false;
  assert.equal(worker.formMakerPartialResult_({ input: { planName: 'legacy' } }, {}, form).formUrl, 'respondent-url');
});

test('resuming a configured job reuses the form and stable question IDs without allocating stock', () => {
  const { form, items, worker } = typedFormFixture();
  const data = { eventType: 'hike', planName: '架空', deadline: '2026-12-30T21:00' };
  const configuration = worker.configureTypedApplicationForm_(form, data, { folderId: 'template-folder' });
  const itemCount = items.length;
  const projectId = 'project';
  const journal = { ...configuration, formId: 'copy', projectId, stepResults: { form: 'completed', sharing: 'completed' } };
  form.getPublishedUrl = () => 'respondent-url';
  form.getEditUrl = () => 'editor-url';
  worker.formMakerRecoverFormFromJournal_ = () => form;
  worker.formMakerReadQrTemplate_ = () => assert.fail('configured form does not require template access');
  worker.formMakerClaimQrStarter_ = () => assert.fail('configured form already owns a starter');
  worker.formMakerWriteCreationJournal_ = () => journal;
  worker.setupManagedFormResponseSync_ = (_form, _input, context) => {
    assert.equal(context.typedItemTitles, configuration.typedItemTitles);
    return { spreadsheetId: 'sheet', projectId, syncEnabled: true };
  };
  const result = worker.formMakerRunCreationSteps_({ input: data, protocolVersion: 1 }, journal);
  assert.equal(result.formId, 'copy');
  assert.equal(items.length, itemCount);
});

test('stock exhaustion releases the existing-project link for another request on the same room', () => {
  const worker = createWorker();
  const now = Date.now();
  const reservation = (jobId, tokenHash) => ({ schemaVersion: 1, jobId, tokenHash, state: 'pending', requestedAt: now, expiresAt: now + 60_000 });
  const linkPath = 'projectFormLinksV1/room-123';
  const jobId = 'a'.repeat(32);
  const tokenHash = 'b'.repeat(64);
  let link = reservation(jobId, tokenHash);
  worker.formMakerWorkerRequest_ = (method, path, request) => {
    if (path === 'rooms/room-123') return { value: { schemaVersion: 6, allocations: {} }, etag: 'room' };
    assert.equal(path, linkPath);
    if (method === 'get') return { value: link, etag: 'link' };
    assert.equal(request.headers['if-match'], 'link');
    assert.ok((link.state === 'pending' && request.body.state === 'processing') ||
      (link.state === 'processing' && request.body.state === 'failed'));
    link = request.body;
    return {};
  };
  worker.formMakerReadCreationJournal_ = () => null;
  worker.formMakerReadQrTemplate_ = () => ({ id: 'base' });
  worker.formMakerClaimQrStarter_ = () => { throw new Error('qr_template_stock_empty'); };
  worker.formMakerWriteCreationJournal_ = () => assert.equal(link.state, 'failed');
  worker.formMakerFinishJob_ = (_job, state, code, result) => {
    assert.equal(state, 'failed');
    assert.equal(code, 'qr_template_stock_empty');
    assert.equal(result, undefined);
  };
  const job = { uid: 'user', jobId, protocolVersion: 2, input: { eventType: 'hike', targetRoomId: 'room-123', targetRoomCapabilityHash: tokenHash } };
  assert.equal(worker.formMakerProcessJob_(job).state, 'failed');
  const newJobId = 'c'.repeat(32);
  const newToken = 'd'.repeat(64);
  link = reservation(newJobId, newToken);
  assert.equal(worker.formMakerClaimProjectRoomLink_({ ...job, jobId: newJobId, input: { ...job.input, targetRoomCapabilityHash: newToken } }).roomId, 'room-123');
  assert.equal(link.state, 'processing');
});

test('QR schema rejects required attachments, non-image attachments, and additional questions', () => {
  const question = { fileUploadQuestion: { types: ['IMAGE'], folderId: 'private-folder' } };
  const item = { title: 'LINEのQRコード', questionItem: { question } };
  const schema = { items: [item] };
  const worker = createWorker({
    ScriptApp: { getOAuthToken: () => 'fake-token' },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(schema) }) },
  });
  assert.equal(worker.formMakerReadQrUpload_('template').folderId, 'private-folder');
  question.required = true;
  assert.throws(() => worker.formMakerReadQrUpload_('template'), /qr_template_invalid/);
  question.required = false;
  question.fileUploadQuestion.types.push('PDF');
  assert.throws(() => worker.formMakerReadQrUpload_('template'), /qr_template_invalid/);
  question.fileUploadQuestion.types.pop();
  schema.items.push(item);
  assert.throws(() => worker.formMakerReadQrUpload_('template'), /qr_template_invalid/);
});

test('typed jobs require a deadline and hash the event type without changing the legacy hash input', () => {
  const worker = createWorker();
  const legacy = { planName: '架空', editorEmail: 'editor@example.com', eventDate: '', deadline: '', description: '' };
  assert.equal(worker.formMakerValidateInput_(legacy, 1), true);
  assert.equal(worker.formMakerCanonicalInputJson_(legacy), JSON.stringify(legacy));
  assert.equal(worker.formMakerValidateInput_({ ...legacy, eventType: 'hike' }, 1), false);
  const typed = { ...legacy, deadline: '2026-12-30T21:00', eventType: 'hike' };
  assert.equal(worker.formMakerValidateInput_(typed, 1), true);
  assert.equal(worker.formMakerValidateInput_({ ...typed, organizer: {} }, 1), false);
  assert.equal(worker.formMakerValidateInput_({ ...typed, eventType: 'unknown' }, 1), false);
  assert.equal(worker.formMakerCanonicalInputJson_(typed), JSON.stringify(typed));
});

test('restored QR stock is claimed once across journal retries and different jobs', () => {
  const state = { SANPO_FORM_MAKER_QR_STARTER_IDS: '["starter-a","starter-b","starter-c"]' };
  const worker = createWorker({
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => ({ ...state }),
      setProperty: (key, value) => { state[key] = value; },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  });
  worker.formMakerReadPrivateQrStarter_ = (id) => ({
    form: { id },
    upload: { folderId: id === 'starter-b' ? 'starter-a-folder' : id + '-folder' },
  });
  worker.formMakerAssertPrivateQrFolder_ = () => {};
  const base = { id: 'base', upload: { folderId: 'base-folder' } };
  assert.equal(worker.formMakerClaimQrStarter_({ uid: 'first', jobId: 'first-job' }, base).id, 'starter-a');
  assert.equal(worker.formMakerClaimQrStarter_({ uid: 'first', jobId: 'first-job' }, base).id, 'starter-a');
  assert.throws(() => worker.formMakerClaimQrStarter_({ uid: 'second', jobId: 'next-job' }, base), /qr_template_invalid/);
  state.SANPO_FORM_MAKER_QR_STARTER_IDS = '["starter-a","starter-c"]';
  assert.equal(worker.formMakerClaimQrStarter_({ uid: 'second', jobId: 'next-job' }, base).id, 'starter-c');
  assert.throws(() => worker.formMakerClaimQrStarter_({ uid: 'third', jobId: 'last-job' }, base), /qr_template_stock_empty/);
});

test('capacity uses passengers and QR payload is never read during response normalization', () => {
  const worker = createWorker();
  worker.responseParticipantKey_ = (id) => id;
  const normalize = (driver, capacity) => worker.normalizeManagedFormResponse_({
    getId: () => 'response',
    getTimestamp: () => new Date(1),
    getItemResponses: () => Object.entries({
      '氏名（フルネーム）': '応募者',
      '学年': '2年',
      'LINEの表示名': 'LINE応募者',
      '車出しは可能ですか？': driver,
      '乗車可能人数（運転手を含む）': capacity,
      'LINEのQRコード': 'private',
    }).map(([title, value]) => ({
      getItem: () => ({ getTitle: () => title }),
      getResponse() {
        assert.notEqual(title, 'LINEのQRコード');
        return value;
      },
    })),
  });
  assert.equal(normalize('可能', '5').capacity, 4);
  assert.equal(normalize('可能', '1').capacity, 0);
  assert.equal(normalize('可能', '3.5').capacity, 0);
  assert.equal(normalize('不可', '5').capacity, 0);
  assert.equal(normalize('可能', '5').name, '応募者');
  assert.equal(normalize('可能', '5').lineDisplayName, 'LINE応募者');
});

test('renamed and reordered questions retain applicant and handoff meaning through stable item IDs', () => {
  const { form, items, worker } = typedFormFixture();
  worker.responseParticipantKey_ = (id) => id;
  const metadata = worker.configureTypedApplicationForm_(form, { eventType: 'outing', planName: '架空', deadline: '2026-12-30T21:00' },
    { folderId: 'template-folder' });
  const values = {
    '氏名（フルネーム）': '応募者',
    '学年': '3年',
    'LINEの表示名': 'LINE応募者',
    'LINEのQRコード': 'private',
    '車出しは可能ですか？': '可能',
    '乗車可能人数（運転手を含む）': '5',
  };
  const responses = items.filter((item) => Object.hasOwn(values, item.title)).reverse().map((item, index) => {
    const value = values[item.title];
    item.setTitle('変更された質問' + index);
    return {
      getItem: () => item,
      getResponse() { assert.notEqual(value, 'private'); return value; },
    };
  });
  const response = { getId: () => 'response', getTimestamp: () => new Date(1), getItemResponses: () => responses };
  const applicant = worker.normalizeManagedFormResponse_(response, metadata);
  assert.equal(applicant.name, '応募者');
  assert.equal(applicant.grade, 3);
  assert.equal(applicant.lineDisplayName, 'LINE応募者');
  assert.equal(applicant.capacity, 4);
  worker.formMakerParseHandoffResponseKeys_ = () => ['response'];
  assert.equal(worker.formMakerSelectHandoffResponses_([response], 'response', metadata)[0].name, '応募者');
});

test('typed worker snapshots backfill the Google response form ID without changed applicants', () => {
  const publishedUrl = 'https://docs.google.com/forms/d/e/public-id/viewform';
  const metadata = {
    formId: 'editor-form_ID',
    projectId: 'PROJECT1',
    typedItemTitles: {},
    responseCursorMs: Date.now(),
    lastFullRefreshAtMs: Date.now(),
  };
  const form = {
    getPublishedUrl: () => publishedUrl,
    getResponses: () => [],
    getTitle: () => 'Test',
  };
  const writes = [];
  const worker = createWorker({
    FormApp: { openById: () => form },
    Utilities: { DigestAlgorithm: {}, Charset: {}, computeDigest: () => [0] },
  });
  let snapshot = {
    kind: 'formApplicationSync',
    formUrl: publishedUrl,
    applicants: {},
  };
  metadata.lastApplicantsHash = worker.managedApplicationFingerprint_({});
  worker.readManagedFormImport_ = () => metadata;
  worker.writeManagedFormImport_ = () => {};
  worker.firebaseGetJson_ = () => ({ value: snapshot });
  worker.firebasePatchJson_ = (path, value) => {
    writes.push(path);
    snapshot = value;
  };
  assert.equal(worker.syncManagedFormImportById_(metadata.formId, null, false, true), true);
  assert.equal(snapshot.formId, metadata.formId);
  assert.deepEqual(writes, ['rooms/PROJECT1/meta/applicationSync']);
  assert.equal(worker.syncManagedFormImportById_(metadata.formId, null, false, true), false);
  assert.equal(writes.length, 1);
  assert.equal(worker.buildManagedProjectRoom_(metadata, Date.now()).meta.applicationSync.formId, metadata.formId);

  delete metadata.typedItemTitles;
  worker.syncManagedFormImportById_(metadata.formId, null, true, true);
  assert.equal(Object.hasOwn(snapshot, 'formId'), false);
  assert.equal(Object.hasOwn(worker.buildManagedProjectRoom_(metadata, Date.now()).meta.applicationSync, 'formId'), false);

  metadata.typedItemTitles = {};
  metadata.formId = 'unsafe/id';
  worker.syncManagedFormImportById_(metadata.formId, null, true, true);
  assert.equal(Object.hasOwn(snapshot, 'formId'), false);
});
