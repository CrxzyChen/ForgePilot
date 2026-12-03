import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { WorkspaceHistory } from './index.ts';
import { WorkspaceTransactions } from '../transactions/index.ts';

const entry = (id: string, length = 5) => ({
  id, label: id, createdAt: '2026-11-18T00:00:00Z',
  before: [{ path: 'note.txt', content: '前'.repeat(length) }],
  after: [{ path: 'note.txt', content: '后'.repeat(length) }],
});
function fixture(t: TestContext) {
  const root = fs.mkdtempSync(join(tmpdir(), 'studio-history-')), local = join(root, '.aigame/local');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(local, { recursive: true });
  const path = join(local, 'workspace-history.json'), directory = join(local, 'workspace-history-payloads');
  const original = entry('large', 180000), extension = { author: '作者' };
  fs.writeFileSync(path, JSON.stringify({ schemaVersion: '1.0.0', cursor: 1, entries: [original], extension }));
  const head = () => JSON.parse(fs.readFileSync(path, 'utf8')) as {
    schemaVersion: string; archive: string; bytes: number; count: number; cursor: number; metadata: unknown;
  };
  const payload = () => join(directory, head().archive);
  const history = new WorkspaceHistory(root, 'incremental');
  return { root, path, directory, original, extension, history, head, payload };
}

await test('legacy payloads and metadata survive conversion, cursor travel and branch collection', t => {
  const { root, original, history, head, directory, extension } = fixture(t);
  history.append(entry('two'));
  const initial = head();
  assert.equal(initial.schemaVersion, '2.0.0');
  assert.deepEqual(initial.metadata, { extension });
  const reopened = new WorkspaceHistory(root);
  assert.deepEqual(reopened.snapshotEntryAt(0), original);
  assert.deepEqual(reopened.snapshotEntryAt(1), entry('two'));
  const parse = JSON.parse;
  let parsedEntries = 0;
  JSON.parse = (text, reviver) => {
    if (text.includes('"before":')) parsedEntries++;
    return parse(text, reviver);
  };
  try {
    for (const cursor of [1, 2, 1]) {
      reopened.moveCursor(cursor);
      assert.equal(head().archive, initial.archive);
      assert.equal(head().bytes, initial.bytes);
      reopened.reload();
    }
  } finally { JSON.parse = parse; }
  assert.equal(parsedEntries, 0);
  reopened.append(entry('branch'));
  assert.notEqual(head().archive, initial.archive);
  assert.deepEqual(fs.readdirSync(directory), [head().archive]);
  const final = new WorkspaceHistory(root);
  assert.deepEqual(final.audit().events.map(event => event.id), ['large', 'branch']);
  assert.deepEqual(final.entryAt(0), original);
});

await test('an interrupted append and unpublished generation leave the last commit readable and retryable', t => {
  const { root, history, directory, head, payload, path } = fixture(t);
  history.append(entry('two'));
  history.reload();
  const previous = fs.readFileSync(path), committed = head().bytes;
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (to === path) throw Error('injected publication failure');
    return rename(from, to);
  };
  syncBuiltinESMExports();
  try { assert.throws(() => history.append(entry('failed')), /injected publication failure/); }
  finally { fs.renameSync = rename; syncBuiltinESMExports(); }
  assert.deepEqual(fs.readFileSync(path), previous);
  assert.equal(fs.statSync(payload()).size, committed);
  fs.appendFileSync(payload(), '{"incomplete":');
  const reopened = new WorkspaceHistory(root), abandoned = join(directory, randomUUID() + '.jsonl');
  fs.writeFileSync(abandoned, 'incomplete branch');
  reopened.append(entry('retry'));
  assert.deepEqual(new WorkspaceHistory(root).audit().events.map(event => event.id), ['large', 'two', 'retry']);
  assert.deepEqual(fs.readdirSync(directory), [head().archive]);
  assert.equal(fs.statSync(payload()).size, head().bytes);
});

await test('stale owners, open-handle same-length edits, and missing payloads fail before replacing the head', t => {
  const { root, path, history, payload } = fixture(t);
  history.append(entry('two'));
  history.reload();
  const stale = new WorkspaceHistory(root);
  history.append(entry('three'));
  const committed = fs.readFileSync(path);
  assert.throws(() => stale.append(entry('stale')), /WORKSPACE_HISTORY_CONFLICT/);
  assert.deepEqual(new WorkspaceHistory(root).audit().events.map(event => event.id), ['large', 'two', 'three']);
  history.reload();
  const file = payload(), stat = fs.statSync(file), byte = Buffer.alloc(1), fd = fs.openSync(file, 'r+');
  try {
    fs.readSync(fd, byte, 0, 1, 8);
    fs.writeSync(fd, Buffer.from('X'), 0, 1, 8);
    fs.utimesSync(file, stat.atime, stat.mtime);
    assert.throws(() => history.reload(), /WORKSPACE_HISTORY_INVALID/);
    assert.throws(() => history.append(entry('rejected')), /WORKSPACE_HISTORY_INVALID/);
    assert.deepEqual(fs.readFileSync(path), committed);
    fs.writeSync(fd, byte, 0, 1, 8);
  } finally { fs.closeSync(fd); }
  fs.renameSync(file, file + '.missing');
  assert.throws(() => new WorkspaceHistory(root), { code: 'ENOENT' });
  fs.renameSync(file + '.missing', file);
  history.reload();
  assert.equal(history.count, 3);
  fs.writeFileSync(path, '{bad');
  assert.throws(() => new WorkspaceHistory(root), /WORKSPACE_HISTORY_INVALID/);
  fs.writeFileSync(path, committed);
  history.reload();
  history.append(entry('retry'));
  assert.equal(new WorkspaceHistory(root).count, 4);
});

await test('reject malformed large legacy payloads, path escapes and writable hard links', t => {
  const { root, history, path, payload, directory } = fixture(t);
  const original = JSON.parse(fs.readFileSync(path, 'utf8'));
  fs.writeFileSync(path, JSON.stringify({ ...original, entries: [...original.entries, { id: 'invalid' }] }));
  assert.throws(() => new WorkspaceHistory(root, 'incremental'), /WORKSPACE_HISTORY_INVALID/);
  assert(!fs.existsSync(directory));
  fs.writeFileSync(path, JSON.stringify(original));
  history.append(entry('two'));
  const good = fs.readFileSync(path);
  const link = join(root, randomUUID());
  fs.linkSync(payload(), link);
  assert.throws(() => history.reload(), /WORKSPACE_HISTORY_INVALID/);
  fs.unlinkSync(link);
  fs.writeFileSync(path, JSON.stringify({ ...JSON.parse(good.toString()), archive: '../../external' }));
  assert.throws(() => new WorkspaceHistory(root), /WORKSPACE_HISTORY_INVALID/);
  fs.writeFileSync(path, good);
  history.reload();
  assert.equal(history.count, 2);
});

await test('mutable aliases retain their established save and reload behavior', t => {
  const { history, root } = fixture(t);
  const two = entry('two');
  history.append(two);
  two.label = 'modified immediately';
  assert.equal(history.audit().events[1].label, two.label);
  history.reload();
  assert.equal(history.audit().events[1].label, 'two');
  const exposed = history.activeEntry('two')!;
  exposed.before[0].content = 'modified';
  history.append(entry('three'));
  const reopened = new WorkspaceHistory(root);
  assert.equal(reopened.entryAt(1).before[0].content, 'modified');
  reopened.entryAt(1).label = 'transient';
  reopened.reload();
  assert.equal(reopened.entryAt(1).label, 'two');
});

await test('large archived file states round-trip exact code units and remain independently editable', t => {
  const { history, root, path, payload } = fixture(t);
  const record = entry('unicode');
  const content = ('草\ud800\n河畔🌿').repeat(18000);
  record.before[0].content = record.after[0].content = content;
  history.append(record);
  const head = fs.readFileSync(path), rows = fs.readFileSync(payload());
  const reopened = new WorkspaceHistory(root);
  assert.deepEqual(reopened.snapshotEntryAt(1), record);
  assert.equal(reopened.summary().undoLabel, 'unicode');
  assert.deepEqual(fs.readFileSync(path), head);
  assert.deepEqual(fs.readFileSync(payload()), rows);
  reopened.entryAt(1).after[0].content = 'edited';
  reopened.append(entry('next'));
  const saved = new WorkspaceHistory(root).snapshotEntryAt(1);
  assert.equal(saved.before[0].content, content);
  assert.equal(saved.after[0].content, 'edited');
});

await test('consecutive transaction undo and redo restore source without reparsing the archive', t => {
  const { root, original } = fixture(t), note = join(root, 'note.txt');
  const tx = new WorkspaceTransactions(root, () => {});
  fs.writeFileSync(note, original.after[0].content);
  tx.commit('small edit', original.after, [{ path: 'note.txt', content: 'small' }]);
  const parse = JSON.parse;
  let parsedRows = 0;
  JSON.parse = (text, reviver) => {
    if (text.startsWith('{"id":') && text.includes('"before":')) parsedRows++;
    return parse(text, reviver);
  };
  try {
    tx.undo();
    assert.equal(fs.readFileSync(note, 'utf8'), original.after[0].content);
    tx.undo();
    assert.equal(fs.readFileSync(note, 'utf8'), original.before[0].content);
    tx.redo();
    assert.equal(fs.readFileSync(note, 'utf8'), original.after[0].content);
    tx.redo();
    assert.equal(fs.readFileSync(note, 'utf8'), 'small');
  } finally { JSON.parse = parse; }
  assert.equal(parsedRows, 0);
  assert.equal(new WorkspaceHistory(root).cursor, 2);
});
