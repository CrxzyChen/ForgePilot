import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const evidence = mkdtempSync(resolve('artifacts/p49-root-motion-mcp-'));
const root = join(evidence, 'project');
cpSync(resolve(process.argv[2]), root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).includes('.aigame'),
});
const fixture = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const path = 'animations/root-motion.animation.json';
mkdirSync(join(root, 'animations'), { recursive: true });
const text = JSON.stringify(fixture.source);
writeFileSync(join(root, path), text);
const args = {
  path,
  expectedSourceHash: createHash('sha256').update(text).digest('hex'),
  target: fixture.target,
  playback: fixture.cases[0].state,
  fromTick: 0,
  toTick: 135,
};
const result = callImportMcp<{ delta: unknown }>(
  root,
  'animation.root_motion.query',
  args,
);
assert.deepEqual(result.delta, fixture.cases[0].expected);
for (const bad of [
  { ...args, expectedSourceHash: '0'.repeat(64) },
  { ...args, path: 'animations/../root-motion.animation.json' },
  { ...args, extra: 1 },
  { ...args, toTick: 0, fromTick: 1 },
  { ...args, target: { kind: 'node', id: 'node:absent' } },
])
  callImportMcp(root, 'animation.root_motion.query', bad, {
    expectError: true,
  });
assert.equal(readFileSync(join(root, path), 'utf8'), text);
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(
  'PASS root motion MCP rigid delta, revision/path/schema/target guards and read-only source: ' +
    evidence,
);
