import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { WorkspaceHistory } from '../../studio/workspace/history/index.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const baseline = 'artifacts/engine-product/N08/history-append-before';
const snapshots = JSON.parse(fs.readFileSync(join(baseline, 'inputs.json'), 'utf8'));
for (const value of Object.values(snapshots)) assert.equal(hashFile(value.snapshot), value.sha256);
const out = fs.mkdtempSync(resolve('artifacts/engine-product/N08/history-append-'));
const oracle = join(out, 'before.mjs');
await build({ entryPoints: [snapshots['studio/workspace/history/index.ts'].snapshot],
  outfile: oracle, bundle: true, platform: 'node', format: 'esm', packages: 'external', logLevel: 'silent' });
const { WorkspaceHistory: Original } = await import(pathToFileURL(oracle).href);
const entry = (id, length = 12) => ({ id, label: id, createdAt: '2026-10-17T00:00:00Z',
  before: [{ path: 'scripts/value.txt', content: '前'.repeat(length) }],
  after: [{ path: 'scripts/value.txt', content: '后'.repeat(length) }] });
const pathFor = root => join(root, '.aigame/local/workspace-history.json');
const seed = root => {
  fs.mkdirSync(dirname(pathFor(root)), { recursive: true });
  fs.writeFileSync(pathFor(root), JSON.stringify({ schemaVersion: '1.0.0', cursor: 2, entries: [entry('one'), entry('two')] }));
};
function pair(label, action) {
  const roots = [join(out, label+'-before'), join(out, label+'-after')]; roots.forEach(seed);
  const owners = [new Original(roots[0]), new WorkspaceHistory(roots[1])];
  owners.forEach((owner, index) => action(owner, roots[index]));
  assert.deepEqual(owners[1].summary(), owners[0].summary());
  assert.deepEqual(owners[1].audit(), owners[0].audit());
  for (let index = 0; index < owners[0].count; index++)
    assert.deepEqual(owners[1].entryAt(index), owners[0].entryAt(index));
  assert.deepEqual(fs.readFileSync(pathFor(roots[1])), fs.readFileSync(pathFor(roots[0])));
}
await runEngineGate('N08', 'engine-history-append-reuse/1', 'history-append-reuse',
  process.argv.includes('--baseline') ? 'BASELINE' : 'REGRESSION', [
    { id: 'durable-bytes-and-mutable-alias-behavior-match-before', run() {
      pair('input-alias', owner => {
        const value = entry('three'); owner.append(value); value.label = 'immediate';
        assert.equal(owner.audit().events.at(-1).label, 'immediate');
        owner.reload(); assert.equal(owner.audit().events.at(-1).label, 'three');
        value.label = 'late mutation'; assert.equal(owner.audit().events.at(-1).label, 'three');
      });
      for (const accessor of ['entryAt', 'activeEntry']) pair('exposed-'+accessor, owner => {
        owner.append(entry('three'));
        const value = accessor === 'entryAt' ? owner.entryAt(0) : owner.activeEntry('one');
        value.label = 'exposed'; value.before[0].content = 'mutated';
        owner.reload(); assert.equal(owner.audit().events[0].label, 'one');
      });
      pair('sequential-appends', owner => {
        const value = entry('three'); owner.append(value); value.label = 'saved-again';
        owner.append(entry('four')); owner.reload();
        assert.equal(owner.audit().events[2].label, 'saved-again');
      });
      pair('cursor-and-branch', owner => {
        owner.append(entry('three')); owner.reload(); owner.moveCursor(1);
        owner.reload(); owner.append(entry('branch')); owner.reload();
        assert.equal(owner.count, 2);
      });
      pair('external-replacement', (owner, root) => {
        owner.append(entry('three'));
        const bytes = fs.readFileSync(pathFor(root), 'utf8'), stat = fs.statSync(pathFor(root));
        fs.writeFileSync(pathFor(root), bytes.replaceAll('three', 'other'));
        fs.utimesSync(pathFor(root), stat.atime, stat.mtime);
        owner.reload(); assert.equal(owner.audit().events.at(-1).label, 'other');
      });
      pair('failed-rename', (owner, root) => {
        const rename = fs.renameSync;
        fs.renameSync = (from, to) => { if (to === pathFor(root)) throw Error('controlled rename failure'); return rename(from, to); };
        syncBuiltinESMExports();
        try { assert.throws(() => owner.append(entry('three')), /controlled rename failure/); }
        finally { fs.renameSync = rename; syncBuiltinESMExports(); }
        owner.reload(); assert.equal(owner.count, 2);
      });
      return { differentialJourneys: 7, durableBytesEqual: true };
    } },
    { id: 'owned-append-reload-does-not-reparse-all-prior-payloads', run() {
      const root = join(out, 'work'); seed(root);
      fs.writeFileSync(pathFor(root), JSON.stringify({ schemaVersion: '1.0.0', cursor: 16,
        entries: Array.from({ length: 16 }, (_, index) => entry('initial-'+index, 32768)) }));
      const owner = new WorkspaceHistory(root), parse = JSON.parse;
      let fullParses = 0, fullParsedUtf16 = 0, entryParses = 0;
      JSON.parse = (text, ...args) => {
        if (typeof text === 'string' && text.includes('"schemaVersion"') && text.includes('"entries"')) {
          fullParses++; fullParsedUtf16 += text.length;
        } else if (typeof text === 'string' && text.includes('appended-')) entryParses++;
        return parse(text, ...args);
      };
      try { for (let index = 0; index < 8; index++) { owner.append(entry('appended-'+index, 32768)); owner.reload(); } }
      finally { JSON.parse = parse; }
      const work = { appended: 8, count: owner.count, fullParses, fullParsedUtf16, entryParses };
      fs.writeFileSync(join(out, 'work.json'), JSON.stringify(work, null, 2));
      assert.equal(owner.count, 24); assert.equal(fullParses, 0);
      assert(entryParses <= 8);
      return work;
    } },
  ], [process.argv[1], join(baseline, 'inputs.json'), ...Object.values(snapshots).map(value => value.snapshot),
    'docs/development/contracts/N08-HISTORY-APPEND-REUSE.md', 'studio/workspace/history/index.ts',
    'studio/workspace/transactions/persistence.ts', 'studio/workspace/history/serialize-history.ts',
    'studio/workspace/transactions/atomic-json-parts.ts', 'package-lock.json'],
  () => [oracle, join(out, 'work.json')]);
