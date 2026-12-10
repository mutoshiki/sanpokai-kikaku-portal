import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const declarationsPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/index.d.ts');

test('workspace declarations include Circle navigation callback and unknown response counts', async () => {
  const declarations = await readFile(declarationsPath, 'utf8');
  assert.match(declarations, /responseCount\?:\s*number\s*\|\s*null/);
  assert.match(declarations, /onViewApplicants\?:\s*\(\)\s*=>\s*void/);
});
