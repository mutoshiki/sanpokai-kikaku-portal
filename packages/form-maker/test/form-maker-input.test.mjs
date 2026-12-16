import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialFormMakerInput } from '../src/form-maker-input.js';
import { canonicalInput } from '../src/form-maker-session.js';

test('initializes the template from the project and preserves the reserved request on retry', () => {
  const project = { projectName: '雪山', eventDate: '2026-12-28', deadline: '2026-12-22', eventType: 'ski' };
  const input = createInitialFormMakerInput({ project, savedInput: { deadline: '2026-12-21', organizer: {} } });
  assert.equal(input.planName, '雪山');
  assert.equal(input.eventDate, '2026-12-28');
  assert.equal(input.deadline, '2026-12-22');
  assert.equal(input.eventType, 'ski');
  assert.equal('organizer' in input, false);
  const reservedProject = { ...project, jobId: 'a'.repeat(32), projectName: '新しい企画名', eventType: 'hike' };
  assert.deepEqual(createInitialFormMakerInput({ project: reservedProject, savedInput: input }), input);
  assert.equal('eventType' in createInitialFormMakerInput({ project: reservedProject, savedInput: { planName: '旧企画' } }), false);
});

test('validates template inputs and preserves legacy canonical inputs', () => {
  const input = { planName: '山歩き', editorEmail: 'editor@example.com', deadline: '2026-12-28' };
  assert.equal('eventType' in canonicalInput(input), false);
  for (const eventType of ['hike', 'ski', 'outing']) assert.equal(canonicalInput({ ...input, eventType }).eventType, eventType);
  for (const eventType of ['unknown', ' ski', '', null, ['ski']]) assert.throws(() => canonicalInput({ ...input, eventType }), /企画タイプ/);
  assert.throws(() => canonicalInput({ ...input, eventType: 'outing', deadline: '' }), /応募締切日/);
  assert.throws(() => canonicalInput({ ...input, eventType: 'outing', organizer: {} }), /企画者の回答/);
});
test('project context initializes only editable form fields before link reservation', () => {
  const project = { roomId: 'ROOM-A', projectName: '秋名山企画', eventDate: '2026-11-02' };
  const input = createInitialFormMakerInput({
    project,
    savedInput: { editorEmail: 'editor@example.test', description: '集合場所は駅前です。' },
  });

  assert.deepEqual(input, {
    planName: '秋名山企画',
    editorEmail: 'editor@example.test',
    eventDate: '2026-11-02',
    deadline: '',
    description: '集合場所は駅前です。',
  });
  assert.deepEqual(canonicalInput(input), input);
});

test('sample input stays editable and excludes project capability fields', () => {
  const input = createInitialFormMakerInput({
    project: {
      roomId: 'DEBUG-ROOM',
      projectName: 'サンプル企画',
      eventDate: '2026-11-02',
      sampleInput: { editorEmail: 'sample@example.invalid', deadline: '2026-10-31' },
    },
  });

  assert.equal(input.planName, 'サンプル企画');
  assert.equal(input.editorEmail, 'sample@example.invalid');
  assert.equal('targetRoomId' in input, false);
  assert.equal('targetRoomJobId' in input, false);
  assert.equal('targetRoomCapability' in input, false);
});
