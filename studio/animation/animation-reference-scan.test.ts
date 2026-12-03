import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { scanAnimationReferences } from './animation-reference-scan.ts';
await test('numeric geometry cannot hide exact string references or exhaust reference recursion', () => {
  const root = mkdtempSync(resolve('artifacts/animation-reference-'));
  for (const d of ['models', 'animations', 'scenes', 'prefabs'])
    mkdirSync(join(root, d));
  writeFileSync(
    join(root, 'project.aigame.json'),
    JSON.stringify({ paths: { scenes: 'scenes' } }),
  );
  writeFileSync(
    join(root, 'models/fixture.json'),
    JSON.stringify({
      positions: Array(1100000).fill(0),
      nested: { id: 'bone:kept' },
    }),
  );
  let report = scanAnimationReferences(root, ['bone:kept']);
  assert(report.complete, JSON.stringify(report.diagnostics));
  assert.equal(report.references.length, 1);
  assert.equal(report.references[0].pointer, '/nested/id');
  writeFileSync(
    join(root, 'models/fixture.json'),
    ' {"nested":{"id":"\\u0062one:kept"}}',
  );
  report = scanAnimationReferences(root, ['bone:kept']);
  assert(report.complete);
  assert.equal(report.references.length, 1);
  writeFileSync(
    join(root, 'models/fixture.json'),
    JSON.stringify({ values: Array(1000001).fill('x') }),
  );
  report = scanAnimationReferences(root, ['bone:kept']);
  assert.equal(report.complete, false);
  assert(report.diagnostics.some((d) => d.message.includes('budget')));
});
