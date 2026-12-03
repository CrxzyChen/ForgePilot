import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { ChangeSetPublicProjectionCache } from './public-projection-cache.ts';

const record = (summary = 'Neutral'): StudioChangeSet => ({
  schemaVersion: '1.0.0',
  id: 'changeset:neutral',
  summary,
  createdAt: '2026-01-01T00:00:00.000Z',
  status: 'awaitingApproval',
  baseFingerprint: 'base',
  proposalHash: 'proposal',
  operations: [],
  selectedOperationIds: [],
  files: [],
  approval: null,
  testResult: null,
  error: null,
});

void test('public projections own every returned graph and never retain private bodies', () => {
  const cache = new ChangeSetPublicProjectionCache();
  const source = record();
  cache.set('a', 'v1', source);
  source.summary = 'caller changed source';
  const first = cache.get('a', 'v1')!;
  first.files.push({
    path: 'injected',
    beforeHash: null,
    afterHash: null,
  } as StudioChangeSet['files'][number]);
  first.summary = 'caller changed result';
  assert.equal(cache.get('a', 'v1')!.summary, 'Neutral');
  assert.deepEqual(cache.get('a', 'v1')!.files, []);
  cache.set('a', 'v2', {
    ...record(),
    approvedFiles: [{ content: 'private' }],
  } as StudioChangeSet);
  assert.equal(cache.get('a', 'v2'), undefined);
  cache.set('b', 'v1', { ...record(), originalFiles: [] } as StudioChangeSet);
  assert.equal(cache.get('b', 'v1'), undefined);
});

void test('entry and string-storage budgets evict without weakening the fresh revision key', () => {
  const cache = new ChangeSetPublicProjectionCache(2, 4096);
  for (const path of ['a', 'b']) cache.set(path, 'v1', record());
  assert(cache.get('a', 'v1'));
  cache.set('c', 'v1', record());
  assert.equal(cache.get('b', 'v1'), undefined);
  assert(cache.get('a', 'v1'));
  assert.equal(cache.get('a', 'changed-bytes'), undefined);
  assert.equal(cache.get('a', 'v1'), undefined);
  cache.set('c', 'too-large', record('x'.repeat(5000)));
  assert.equal(cache.get('c', 'too-large'), undefined);
  assert.equal(cache.get('c', 'v1'), undefined);
  const oneRecordBytes =
    2 * ('a'.length + 'v1'.length + JSON.stringify(record()).length);
  const bytesOnly = new ChangeSetPublicProjectionCache(100, oneRecordBytes);
  bytesOnly.set('a', 'v1', record());
  bytesOnly.set('b', 'v1', record());
  assert.equal(bytesOnly.get('a', 'v1'), undefined);
  assert(bytesOnly.get('b', 'v1'));
});
