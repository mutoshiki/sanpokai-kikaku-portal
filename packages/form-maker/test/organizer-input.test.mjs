import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalInput } from '../src/form-maker-session.js';
import { createInitialFormMakerInput } from '../src/form-maker-input.js';
import { createProjectJobStorage } from '../src/project-job-storage.js';

const base = { planName: '日帰り登山', editorEmail: 'editor@example.invalid' };
const organizer = { name: '山本 直人', studentId: 'TEST-0001', grade: '3年', department: '架空学部', lineName: 'やまもと', canDrive: false, carModel: '', capacity: '', carNotes: '', notes: '' };

test('optional organizer is omitted from old request hashes, and enabled answers are canonical', () => {
  assert.equal(Object.hasOwn(canonicalInput(base), 'organizer'), false);
  assert.equal(Object.hasOwn(canonicalInput({ ...base, organizer: null }), 'organizer'), false);
  assert.deepEqual(canonicalInput({ ...base, organizer: { ...organizer, name: ' 山本 直人 ' } }).organizer, organizer);
});

test('organizer requires all normal required answers and a valid explicit passenger capacity', () => {
  for (const field of ['name', 'studentId', 'grade', 'department', 'lineName']) {
    assert.throws(() => canonicalInput({ ...base, organizer: { ...organizer, [field]: '' } }));
  }
  for (const capacity of ['', -1, 1.5, 21, 'no']) {
    assert.throws(() => canonicalInput({ ...base, organizer: { ...organizer, canDrive: true, carModel: 'テスト車', capacity } }));
  }
  assert.equal(canonicalInput({ ...base, organizer: { ...organizer, canDrive: true, carModel: 'テスト車', capacity: '0' } }).organizer.capacity, 0);
  assert.throws(() => canonicalInput({ ...base, organizer: { ...organizer, name: 'a\u0000b' } }));
});

test('organizer draft survives reload only in its own project and excludes unknown fields', () => {
  const values = new Map();
  const storage = { getItem: k => values.get(k), setItem: (k, v) => values.set(k, v) };
  const a = createProjectJobStorage({ roomId: 'ORGROOMA', storage });
  const b = createProjectJobStorage({ roomId: 'ORGROOMB', storage });
  assert.equal(a.writeInput({ ...base, organizer: { ...organizer, token: 'must-not-persist' } }), true);
  const restored = createInitialFormMakerInput({ project: { projectName: base.planName }, savedInput: a.readInput() });
  assert.deepEqual(restored.organizer, organizer);
  assert.equal(b.readInput()?.organizer, undefined);
});
