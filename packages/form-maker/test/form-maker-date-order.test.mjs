import test from 'node:test';
import assert from 'node:assert/strict';
import { getApplicationDateOrderError } from '../src/form-maker-input.js';

test('the application deadline may be the event date or earlier, but not later', () => {
  const message = '応募締切日は実施日以前の日付にしてください。';
  assert.equal(getApplicationDateOrderError({ eventDate: '2026-10-20', deadline: '2026-10-21' }), message);
  assert.equal(getApplicationDateOrderError({ eventDate: '2026-10-20', deadline: '2026-10-20' }), '');
  assert.equal(getApplicationDateOrderError({ eventDate: '2026-10-20', deadline: '2026-10-19' }), '');
  assert.equal(getApplicationDateOrderError({ eventDate: '', deadline: '2026-10-21' }), '');
  assert.equal(getApplicationDateOrderError({ eventDate: '2026-10-20', deadline: '' }), '');
});
