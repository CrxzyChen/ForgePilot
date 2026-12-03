import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DocumentSession } from '../studio/electron/renderer/features/documents/index.ts';

const tab = {
  path: 'scripts/demo.ts',
  title: 'demo.ts',
  kind: 'code' as const,
  pinned: false,
};
const original = { source: 'base', hash: 'hash-base' };
function setup() {
  const session = new DocumentSession([tab]);
  session.installRead(tab.path, session.generation(tab.path), original);
  return session;
}
function edit(session: DocumentSession, source: string) {
  session.updateBuffers((current) => ({
    ...current,
    [tab.path]: { ...current[tab.path]!, source },
  }));
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// A receipt acknowledges only submitted text; subsequent typing stays dirty.
{
  const session = setup();
  edit(session, 'submitted');
  const disk = deferred<{ source: string; hash: string }>();
  const pending = session.save(
    tab.path,
    session.getSnapshot().buffers[tab.path]!,
    () => disk.promise,
  );
  let duplicateWrites = 0;
  assert.equal(
    await session.save(
      tab.path,
      session.getSnapshot().buffers[tab.path]!,
      async () => {
        duplicateWrites++;
        return original;
      },
    ),
    false,
  );
  assert.equal(duplicateWrites, 0);
  edit(session, 'typed during save');
  disk.resolve({ source: 'submitted', hash: 'hash-saved' });
  assert.equal(await pending, true);
  assert.deepEqual(session.getSnapshot().buffers[tab.path], {
    source: 'typed during save',
    savedSource: 'submitted',
    baseHash: 'hash-saved',
  });
  assert.equal(session.saving, false);
}

// Closing is atomic and respects discard rejection, selection and stale reads.
{
  const session = setup();
  const generation = session.generation(tab.path);
  edit(session, 'dirty');
  const before = session.getSnapshot();
  assert.equal(
    session.close([tab.path], () => false),
    false,
  );
  assert.equal(session.getSnapshot(), before);
  const second = { ...tab, path: 'scripts/second.ts' };
  session.updateDocuments((current) => [...current, second]);
  assert.equal(
    session.close([tab.path], (dirty) => dirty.length === 1),
    true,
  );
  assert.equal(session.getSnapshot().activeDocument, second.path);
  assert.equal(session.installRead(tab.path, generation, original), false);
  session.updateDocuments((current) => [...current, tab]);
  assert.equal(session.installRead(tab.path, generation, original), false);
  assert.equal(
    session.installRead(tab.path, session.generation(tab.path), {
      source: 'reopened',
      hash: 'new',
    }),
    true,
  );
  assert.equal(session.getSnapshot().buffers[tab.path]!.source, 'reopened');
}

// A pre-close save must never acknowledge a newly opened incarnation.
{
  const session = setup();
  edit(session, 'submitted');
  const disk = deferred<{ source: string; hash: string }>();
  const pending = session.save(
    tab.path,
    session.getSnapshot().buffers[tab.path]!,
    () => disk.promise,
  );
  session.close([tab.path], () => true);
  session.updateDocuments([tab]);
  session.installRead(tab.path, session.generation(tab.path), original);
  disk.resolve({ source: 'submitted', hash: 'saved' });
  assert.equal(await pending, false);
  assert.equal(session.getSnapshot().buffers[tab.path]!.source, 'base');
}

// Watcher conflicts preserve edits; an older baseline cannot replace a newer one.
{
  const session = setup();
  const observed = session.getSnapshot().buffers[tab.path]!;
  edit(session, 'local');
  session.reconcileRead(tab.path, session.generation(tab.path), observed, {
    source: 'external',
    hash: 'external-hash',
  });
  assert.equal(session.getSnapshot().buffers[tab.path]!.source, 'local');
  assert.equal(session.getSnapshot().buffers[tab.path]!.externalConflict, true);
  session.updateBuffers({
    [tab.path]: {
      source: 'fresh',
      savedSource: 'fresh',
      baseHash: 'fresh-hash',
    },
  });
  session.reconcileRead(tab.path, session.generation(tab.path), observed, {
    source: 'late external',
    hash: 'late',
  });
  assert.equal(session.getSnapshot().buffers[tab.path]!.baseHash, 'fresh-hash');
}

// Unmount invalidates pending work, including across React's effect replay.
{
  const session = setup();
  edit(session, 'submitted');
  const generation = session.generation(tab.path);
  const disk = deferred<{ source: string; hash: string }>();
  const pending = session.save(
    tab.path,
    session.getSnapshot().buffers[tab.path]!,
    () => disk.promise,
  );
  session.dispose();
  session.activate();
  const before = session.getSnapshot();
  disk.resolve({ source: 'submitted', hash: 'saved' });
  assert.equal(await pending, false);
  assert.equal(session.installRead(tab.path, generation, original), false);
  assert.equal(session.getSnapshot(), before);
}

// Material canonicalization still preserves edits made during the write.
{
  const session = setup();
  edit(session, '{"a":1}');
  await session.save(
    tab.path,
    session.getSnapshot().buffers[tab.path]!,
    async () => ({
      source: '{\n  "a": 1\n}\n',
      hash: 'normalized',
      normalizedSource: '{\n  "a": 1\n}\n',
    }),
  );
  assert.equal(
    session.getSnapshot().buffers[tab.path]!.source,
    session.getSnapshot().buffers[tab.path]!.savedSource,
  );
}
const output = mkdtempSync(resolve('artifacts/r9-document-session-'));
// Validation queues a save for its original document, independent of active tab.
{
  const session = setup();
  const operation = session.beginValidation(tab.path, 'hash-base');
  assert.equal(session.requestValidatedSave('another.txt'), false);
  assert.equal(session.requestValidatedSave(tab.path), 'new');
  assert.equal(session.requestValidatedSave(tab.path), 'existing');
  assert.equal(session.consumeValidatedSave(), null);
  session.activateDocument('another.txt');
  session.finishValidation(operation, 'validated source');
  const queued = session.consumeValidatedSave();
  assert.equal(queued?.path, tab.path);
  assert.equal(queued?.resultSource, 'validated source');
  assert.equal(session.consumeValidatedSave(), null);
  const old = session.beginValidation(tab.path, 'hash-base');
  session.requestValidatedSave();
  session.close([tab.path], () => true);
  session.finishValidation(old, 'late validated source');
  const stale = session.consumeValidatedSave()!;
  assert.equal(session.isCurrent(stale.path, stale.generation), false);
  const disposed = session.beginValidation(tab.path, 'hash-base');
  session.requestValidatedSave();
  session.dispose();
  session.finishValidation(disposed, 'after unmount');
  assert.equal(session.consumeValidatedSave(), null);
}
{
  const session = new DocumentSession([]);
  const closeOld = session.connect();
  const oldGeneration = session.generation('example.txt');
  const closeCurrent = session.connect();
  const currentGeneration = session.generation('example.txt');
  assert.equal(session.isCurrent('example.txt', oldGeneration), false);
  closeOld();
  assert.equal(session.isCurrent('example.txt', currentGeneration), true);
  closeCurrent();
  assert.equal(session.isCurrent('example.txt', currentGeneration), false);
}
const paths = [
  'studio/electron/renderer/features/documents/index.ts',
  'studio/electron/renderer/features/documents/document-session.ts',
  'studio/electron/renderer/features/documents/use-document-session.ts',
  'studio/electron/renderer/features/documents/editor-save-state.ts',
  'studio/electron/renderer/Workbench.tsx',
  'scripts/check-r9-document-session.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptance: 'P57-01 document state and queued validation save',
      environment: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      assertions: [
        'inflight-edit-and-save-lock',
        'discard-selection-late-read',
        'close-reopen-late-receipt',
        'external-conflict-and-stale-baseline',
        'unmount-effect-replay',
        'material-canonicalization',
        'queued-validation-save-owner',
        'connection-owned-cleanup',
      ],
      sources: Object.fromEntries(
        paths.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, groups: 8, output }));
