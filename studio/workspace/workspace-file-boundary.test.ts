import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../project/project-manager.ts';
import { StudioCommandRegistry } from './studio-command-registry.ts';
import { WorkspaceTransactions } from './transactions/index.ts';
import { SceneResourceContextReader } from './scene-resource-context.ts';
import { changeTransactionIdentity, readTransactionReceipt, transactionReceiptPath } from './workspace-transaction-receipts.ts';

const output = resolve('artifacts/reviews/2026-11-18-fixes/paths');
mkdirSync(output, { recursive: true });
function fixture() {
  const base = mkdtempSync(join(output, 'files-'));
  const root = join(base, 'project'), sibling = join(base, 'sibling');
  mkdirSync(root); mkdirSync(sibling);
  return { base, root, sibling };
}
const owner = (root: string) => new WorkspaceTransactions(root, () => {});
const file = (path: string, content: string | null) => ({ path, content });
const pendingPath = (root: string) => join(root, '.aigame/local/pending-workspace-transaction.json');

await test('ordinary source transaction preserves commit, undo and redo bytes', () => {
  const { root } = fixture(), tx = owner(root);
  tx.commit('create', [file('docs/nested/note.txt', null)], [file('docs/nested/note.txt', 'saved')]);
  assert.equal(readFileSync(join(root, 'docs/nested/note.txt'), 'utf8'), 'saved');
  tx.undo(); assert(!existsSync(join(root, 'docs/nested/note.txt')));
  tx.redo(); assert.equal(readFileSync(join(root, 'docs/nested/note.txt'), 'utf8'), 'saved');
  assert(!existsSync(pendingPath(root)));
});

await test('old full-image history travels and compensates without rewriting equivalent bytes', () => {
  const { root } = fixture();
  const guard = '守卫A', guardPath = join(root, 'guard.txt');
  const before = [file('guard.txt', guard), file('letter.txt', 'A'), file('encoding.bin', 'YQ==')];
  const encoded = (path: string, content: string) => ({ path, content, encoding: 'base64' as const });
  const after = [encoded('guard.txt', Buffer.from(guard).toString('base64')), encoded('letter.txt', 'Qg=='), encoded('encoding.bin', 'YQ==')];
  const entry = { id: 'old-copy', label: 'old copy', createdAt: '2026-11-18T00:00:00.000Z', before, after };
  mkdirSync(join(root, '.aigame/local'), { recursive: true });
  writeFileSync(join(root, '.aigame/local/workspace-history.json'), JSON.stringify({ schemaVersion: '1.0.0', cursor: 1, entries: [entry] }));
  for (const state of after) writeFileSync(join(root, state.path), state.content, state.encoding);
  fs.utimesSync(guardPath, 1000, 1000);
  const mtime = fs.statSync(guardPath).mtimeMs;
  function check(letter: string, encoding: string) {
    assert.equal(readFileSync(join(root, 'letter.txt'), 'utf8'), letter);
    assert.equal(readFileSync(join(root, 'encoding.bin'), 'utf8'), encoding);
    assert.equal(readFileSync(guardPath, 'utf8'), guard);
    assert.equal(fs.statSync(guardPath).mtimeMs, mtime);
  }
  owner(root).undo();
  check('A', 'YQ==');
  owner(root).redo();
  check('B', 'a');
  owner(root).compensateTransaction(entry.id);
  check('A', 'YQ==');
});

await test('overlapping source path spellings retain the original transaction write order', () => {
  const { root } = fixture();
  writeFileSync(join(root, 'note.txt'), 'original');
  owner(root).commit('spelling aliases',
    [file('note.txt', 'original'), file('./note.txt', 'original')],
    [file('note.txt', 'first write'), file('./note.txt', 'original')],
  );
  assert.equal(readFileSync(join(root, 'note.txt'), 'utf8'), 'original');
});

await test('unpaired legacy snapshots apply all proposed targets', () => {
  const { root } = fixture();
  writeFileSync(join(root, 'guard.txt'), 'guard');
  owner(root).commit('legacy snapshot', [file('guard.txt', 'guard')], [file('other.txt', 'created')]);
  assert.equal(readFileSync(join(root, 'other.txt'), 'utf8'), 'created');
  assert.equal(readFileSync(join(root, 'guard.txt'), 'utf8'), 'guard');
});

await test('complete write set rejects linked parents before creating pending or applying earlier files', () => {
  const { root, sibling } = fixture(), tx = owner(root);
  symlinkSync(sibling, join(root, 'linked'), 'junction');
  const before = [file('ordinary.txt', null), file('linked/nested/note.txt', null)];
  const after = before.map(value => file(value.path, 'new'));
  assert.throws(() => tx.commit('reject linked parent', before, after), { code: 'WORKSPACE_PATH_UNSAFE' });
  assert(!existsSync(join(root, 'ordinary.txt')));
  assert(!existsSync(pendingPath(root)));
  assert.deepEqual(readdirSync(sibling), []);
  assert.throws(() => tx.applyApprovedFiles('approved source', [{ path: 'linked/note.txt', content: Buffer.from('new') }]), { code: 'WORKSPACE_PATH_UNSAFE' });
  assert.throws(() => tx.commit('model refusal retained', [file('linked/item.model.json', null)], [file('linked/item.model.json', '{}')]), { code: 'MODEL_TRANSACTION_PATH_UNSAFE' });
});

for (const action of ['undo', 'redo'] as const) {
  await test(`${action} revalidates a replaced source parent without modifying sibling files`, () => {
    const { root, sibling } = fixture(), tx = owner(root);
    mkdirSync(join(root, 'docs')); writeFileSync(join(root, 'docs/note.txt'), 'before');
    tx.commit('update', [file('docs/note.txt', 'before')], [file('docs/note.txt', 'after')]);
    if (action === 'redo') tx.undo();
    const expected = action === 'redo' ? 'before' : 'after';
    writeFileSync(join(sibling, 'note.txt'), expected);
    renameSync(join(root, 'docs'), join(root, 'retained-docs'));
    symlinkSync(sibling, join(root, 'docs'), 'junction');
    const history = tx.historySummary();
    assert.throws(() => tx[action](), { code: 'WORKSPACE_PATH_UNSAFE' });
    assert.deepEqual(tx.historySummary(), history);
    assert.equal(readFileSync(join(sibling, 'note.txt'), 'utf8'), expected);
    assert(!existsSync(pendingPath(root)));
  });
}

await test('prepared recovery keeps evidence and rejects a linked source parent', () => {
  const { root, sibling } = fixture();
  owner(root);
  mkdirSync(join(root, '.aigame/local'), { recursive: true });
  writeFileSync(join(sibling, 'note.txt'), 'after');
  symlinkSync(sibling, join(root, 'docs'), 'junction');
  const pending = JSON.stringify({ schemaVersion: '1.0.0', phase: 'prepared', entry: {
    id: 'review-recovery', label: 'interrupted source write', createdAt: new Date().toISOString(),
    before: [file('docs/note.txt', 'before')], after: [file('docs/note.txt', 'after')],
  } });
  writeFileSync(pendingPath(root), pending);
  assert.throws(() => owner(root), { code: 'WORKSPACE_PATH_UNSAFE' });
  assert.equal(readFileSync(pendingPath(root), 'utf8'), pending);
  assert.equal(readFileSync(join(sibling, 'note.txt'), 'utf8'), 'after');
});

await test('ordinary registry read and move reject linked sources while normal reads remain available', () => {
  const { base, sibling } = fixture();
  const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(base, 'settings'), engineVersion: '0.4.0-preview.1' });
  const project = manager.createProject({ parentDirectory: base, directoryName: 'sdk-project', name: 'File boundary', preset: 'empty-2d', initializeGit: false });
  const registry = new StudioCommandRegistry({ projectRoot: project.root, kernelCliPath: resolve('target/debug/kernelctl.exe') });
  try {
    writeFileSync(join(sibling, 'note.txt'), 'retained');
    symlinkSync(sibling, join(project.root, 'linked'), 'junction');
    assert.throws(() => registry.readText('linked/note.txt'), { code: 'WORKSPACE_PATH_UNSAFE' });
    assert.throws(() => registry.execute('project.file.rename', { from: 'linked/note.txt', to: 'note.txt' }), { code: 'WORKSPACE_PATH_UNSAFE' });
    assert.throws(() => registry.execute('project.file.rename', { from: 'linked/item.model.json', to: 'models/item.model.json' }), { code: 'MODEL_TRANSACTION_PATH_UNSAFE' });
    assert(registry.readText('project.aigame.json').source.includes('File boundary'));
    assert.equal(readFileSync(join(sibling, 'note.txt'), 'utf8'), 'retained');
    assert(!existsSync(join(project.root, 'note.txt')));
  } finally { registry.dispose(); manager.closeProject(); }
});

await test('failed rollback holds reads until all journaled files can be recovered without conflict', async (t) => {
  const { base } = fixture();
  const manager = new ProjectManager({ templateRoot: resolve('templates'), storageDirectory: join(base, 'settings'), engineVersion: '0.4.0-preview.1' });
  const { root } = manager.createProject({ parentDirectory: base, directoryName: 'sdk-project', name: 'Recovery conflict', preset: 'empty-2d', initializeGit: false });
  const options = { projectRoot: root, kernelCliPath: resolve('target/debug/kernelctl.exe') };
  const writer = new StudioCommandRegistry(options);
  const reader = new StudioCommandRegistry(options);
  const first = 'docs/partial-one.txt', second = 'docs/partial-two.txt';
  const firstPath = join(root, first), secondPath = join(root, second);
  const history = writer.snapshot().history;
  const rename = fs.renameSync, remove = fs.unlinkSync;
  let denyRollback = true;
  try {
    t.mock.method(fs, 'renameSync', (from: string, to: string) => {
      if (to === secondPath) throw Object.assign(new Error('second write failed'), { code: 'ENOSPC' });
      return rename(from, to);
    });
    t.mock.method(fs, 'unlinkSync', (path: string) => {
      if (path === firstPath && denyRollback) throw Object.assign(new Error('rollback denied'), { code: 'EACCES' });
      return remove(path);
    });
    syncBuiltinESMExports();
    const files = [first, second].map(path => ({ path, content: Buffer.from('proposed') }));
    assert.throws(() => writer.applyApprovedFiles('two new files', files), {
      code: 'WORKSPACE_RECOVERY_REQUIRED', details: {
        write: { code: 'ENOSPC', message: 'second write failed' },
        recovery: { code: 'EACCES', message: 'rollback denied' },
      },
    });
    const journal = readFileSync(pendingPath(root));
    assert.equal(JSON.parse(journal.toString()).phase, 'prepared');
    assert.equal(readFileSync(firstPath, 'utf8'), 'proposed');
    assert(!existsSync(secondPath));
    for (const read of [() => writer.readText(first), () => reader.snapshot(), () => new StudioCommandRegistry(options)])
      assert.throws(read, { code: 'EACCES' });
    await assert.rejects(new SceneResourceContextReader().read(root, 'scenes/main.game.json', () => true), {
      code: 'WORKSPACE_RECOVERY_REQUIRED',
    });
    assert.deepEqual(readFileSync(pendingPath(root)), journal);

    denyRollback = false;
    writeFileSync(secondPath, 'external edit');
    for (const read of [() => writer.readText(first), () => reader.projectReferences(), () => new StudioCommandRegistry(options)])
      assert.throws(read, { code: 'WORKSPACE_RECOVERY_CONFLICT' });
    assert.equal(readFileSync(firstPath, 'utf8'), 'proposed');
    assert.equal(readFileSync(secondPath, 'utf8'), 'external edit');
    assert.deepEqual(readFileSync(pendingPath(root)), journal);

    remove(secondPath);
    assert.deepEqual(reader.snapshot().history, history);
    assert(!existsSync(firstPath));
    assert(!existsSync(pendingPath(root)));
    t.mock.restoreAll();
    syncBuiltinESMExports();
    writer.applyApprovedFiles('retry two new files', files);
    for (const path of [first, second]) assert.equal(reader.readText(path).source, 'proposed');
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    writer.dispose();
    reader.dispose();
    manager.closeProject();
  }
});

await test('ordinary approval identity preserves receipt and idempotent replay', () => {
  const { root } = fixture(), tx = owner(root);
  const identity = changeTransactionIdentity('review-owner', 'approval', 'apply');
  const files = [{ path: 'note.txt', content: Buffer.from('approved') }];
  assert.equal(tx.applyApprovedFiles('approved', files, undefined, undefined, identity), identity.id);
  const receipt = readTransactionReceipt(root, identity);
  assert.equal(receipt?.identity.id, identity.id);
  assert.equal(receipt?.files[0].path, 'note.txt');
  const history = tx.historySummary();
  assert.equal(tx.applyApprovedFiles('approved replay', files, undefined, undefined, identity), identity.id);
  assert.deepEqual(tx.historySummary(), history);
});

await test('unchanged approved input still requires validation, base hashes and a complete replay receipt', () => {
  const { root } = fixture();
  const guard = { path: 'dependency.json', content: Buffer.from('{}') };
  const files = [guard, { path: 'result.txt', content: Buffer.from('ready') }];
  const path = join(root, guard.path);
  writeFileSync(path, guard.content);
  fs.utimesSync(path, 1000, 1000);
  const mtime = fs.statSync(path).mtimeMs;
  let validations = 0;
  const tx = new WorkspaceTransactions(root, (target, source, candidates) => {
    assert.equal(target, guard.path);
    assert.equal(source, '{}');
    assert.deepEqual(candidates.get('result.txt'), files[1].content);
    validations++;
  });
  const identity = changeTransactionIdentity('review-owner', 'unchanged-input', 'apply');
  assert.throws(() => tx.applyApprovedFiles('wrong base', files, { [guard.path]: null }, undefined, identity),
    { code: 'CHANGESET_FILE_CONFLICT' });
  assert.equal(tx.historySummary().transactionCount, 0);
  assert.equal(tx.applyApprovedFiles('approved', files, undefined, undefined, identity), identity.id);
  assert.equal(validations, 2);
  assert.equal(fs.statSync(path).mtimeMs, mtime);
  const receipt = readTransactionReceipt(root, identity)!;
  assert.deepEqual(receipt.files.map(state => state.path), files.map(state => state.path));
  assert.equal(receipt.files[0].beforeHash, receipt.files[0].afterHash);
  assert.throws(() => tx.applyApprovedFiles('incomplete replay', files.slice(1), undefined, undefined, identity),
    { code: 'WORKSPACE_TRANSACTION_REPLAY_MISMATCH' });
  assert.equal(tx.applyApprovedFiles('retry', files, undefined, undefined, identity), identity.id);
  assert.equal(tx.historySummary().transactionCount, 1);
});

for (const target of ['directory', 'receipt'] as const) {
  await test(`linked ${target} rejects identity commit, receipt read and recovery before source/history changes`, () => {
    const { root, sibling } = fixture(), tx = owner(root);
    const identity = changeTransactionIdentity('review-owner', target, 'apply');
    const receiptPath = transactionReceiptPath(root, identity.id);
    const directory = join(root, '.aigame/local/transaction-receipts');
    mkdirSync(join(root, '.aigame/local'), { recursive: true });
    if (target === 'directory') symlinkSync(sibling, directory, 'junction');
    else { mkdirSync(directory); symlinkSync(sibling, receiptPath, 'junction'); }
    const history = tx.historySummary();
    assert.throws(() => tx.commit('rejected identity', [file('note.txt', null)], [file('note.txt', 'new')], identity), { code: 'WORKSPACE_PATH_UNSAFE' });
    assert.throws(() => readTransactionReceipt(root, identity), { code: 'WORKSPACE_PATH_UNSAFE' });
    assert.deepEqual(tx.historySummary(), history);
    assert(!existsSync(join(root, 'note.txt')));
    assert(!existsSync(pendingPath(root)));
    writeFileSync(join(root, 'note.txt'), 'applied');
    const pending = JSON.stringify({ schemaVersion: '1.0.0', phase: 'applied', entry: {
      id: identity.id, identity, label: 'interrupted approved write', createdAt: new Date().toISOString(),
      before: [file('note.txt', null)], after: [file('note.txt', 'applied')],
    } });
    writeFileSync(pendingPath(root), pending);
    assert.throws(() => owner(root), { code: 'WORKSPACE_PATH_UNSAFE' });
    assert.equal(readFileSync(pendingPath(root), 'utf8'), pending);
    assert.equal(readFileSync(join(root, 'note.txt'), 'utf8'), 'applied');
    assert.deepEqual(tx.historySummary(), history);
    assert.deepEqual(readdirSync(sibling), []);
  });
}
