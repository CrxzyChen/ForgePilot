import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditWorkspaceEvidence, auditWorkspaceFiles } from './lib/workspace-evidence-chain.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex');
const file = (text) => ({
  path: 'scene.json',
  content: Buffer.from(text).toString('base64'),
  encoding: 'base64',
});
const baseline = { 'scene.json': hash('baseline') };
const changes = [
  {
    id: 'changeset:abc',
    files: [
      {
        path: 'scene.json',
        beforeHash: hash('baseline'),
        afterHash: hash('ai'),
      },
    ],
  },
];
const history = {
  cursor: 2,
  entries: [
    {
      id: 'ai',
      label: '应用 ChangeSet changeset:abc: test',
      before: [file('baseline')],
      after: [file('ai')],
    },
    {
      id: 'ui',
      label: 'scene.transform.move',
      before: [{ path: 'scene.json', content: 'ai' }],
      after: [{ path: 'scene.json', content: 'human' }],
    },
  ],
};
const result = auditWorkspaceEvidence(baseline, history, changes);
assert.equal(result.expected.get('scene.json'), hash('human'));
assert.equal(result.nonChangeSetOperations[0].id, 'ui');
const bad = structuredClone(history);
bad.entries[1].before = [file('untracked')];
assert.throws(
  () => auditWorkspaceEvidence(baseline, bad, changes),
  /Broken workspace history/,
);
const mismatched = structuredClone(history);
mismatched.entries[0].after = [file('tampered')];
assert.throws(
  () => auditWorkspaceEvidence(baseline, mismatched, changes),
  /after mismatch/,
);
assert.throws(
  () => auditWorkspaceEvidence(baseline, { ...history, cursor: 1 }, changes),
  /Undone history/,
);
assert.throws(
  () => auditWorkspaceEvidence(baseline, history, []),
  /Unknown or duplicate/,
);
assert.throws(
  () => auditWorkspaceEvidence(baseline, { cursor: 0, entries: [] }, changes),
  /missing from history/,
);
console.log(
  'Workspace evidence chain: mixed history and five rejection cases passed.',
);
const fixture = mkdtempSync(join(tmpdir(), 'forgepilot-source-evidence-'));
writeFileSync(join(fixture, 'scene.json'), 'human');
assert.equal(auditWorkspaceFiles(fixture, result.expected).checkedFiles, 1);
assert.throws(
  () => auditWorkspaceFiles(fixture, new Map()),
  /missing from history/,
);
assert.throws(
  () => auditWorkspaceFiles(fixture, new Map([['scene.json', null]])),
  /missing from history or deleted/,
);
assert.throws(
  () =>
    auditWorkspaceFiles(fixture, new Map([['scene.json', hash('tampered')]])),
  /differs from workspace history/,
);
assert.throws(
  () =>
    auditWorkspaceFiles(
      fixture,
      new Map([...result.expected, ['missing.json', hash('missing')]]),
    ),
  /Source files missing/,
);
mkdirSync(join(fixture, 'out'));
writeFileSync(join(fixture, 'out', 'generated.txt'), 'derived');
assert.equal(auditWorkspaceFiles(fixture, result.expected).checkedFiles, 1);
mkdirSync(join(fixture, 'nested', 'out'), { recursive: true });
writeFileSync(join(fixture, 'nested', 'out', 'untracked.ts'), 'source');
assert.throws(
  () => auditWorkspaceFiles(fixture, result.expected),
  /nested\/out\/untracked.ts/,
);
console.log(
  'Workspace files: extra/deleted/missing/tampered source rejected; derived-root exclusion is bounded.',
);
