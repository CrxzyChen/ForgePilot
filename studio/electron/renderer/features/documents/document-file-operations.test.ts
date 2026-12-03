import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DocumentSession } from './document-session.ts';
import { SourceHandoffCoordinator } from './source-handoff.ts';

const score = 'scripts/behaviors/score.ts';
const hud = 'scripts/behaviors/hud.ts';
const moved = 'scripts/moved/renamed.ts';
void test('Inspector drafts share dirty admission, retain a failed edit and isolate document saves', async () => {
  const session = new DocumentSession([score, hud].map(path => ({path, title:path, kind:'code', pinned:true})));
  const scoreField = {}, hudField = {};
  let scoreWrites = 0, hudWrites = 0, allowSave = false;
  session.setInspectorDraft(scoreField, {path:score, revision:{}, save:async () => {
    scoreWrites++;
    if (allowSave) session.setInspectorDraft(scoreField, null);
    return allowSave;
  }});
  session.setInspectorDraft(hudField, {path:hud, revision:{}, save:async () => {
    hudWrites++;
    session.setInspectorDraft(hudField,null);
    return true;
  }});
  assert.deepEqual(session.dirtyPaths(),[score,hud]);
  assert.equal(session.prepareClose(paths=>{assert.deepEqual(paths,[score,hud]);return false;}),false);
  assert.equal(await session.saveInspectorDrafts(score),false);
  assert.deepEqual(session.dirtyPaths(),[score,hud]);
  assert.equal(session.close([score],dirty=>{assert.deepEqual(dirty.map(tab=>tab.path),[score]);return false;}),false);
  allowSave = true;
  assert.equal(await session.saveInspectorDrafts(score),true);
  assert.deepEqual([scoreWrites,hudWrites],[2,0]);
  assert.equal(await session.saveInspectorDrafts(),true);
  assert.deepEqual(session.dirtyPaths(),[]);
});

void test('Closing cannot discard an in-flight Inspector save or resume a retired field callback', async () => {
  const session = sessionWithDrafts();
  const field = {};
  let finish!: (saved:boolean)=>void;
  const write=new Promise<boolean>(resolve=>{finish=resolve;});
  let secondWrites=0;
  session.setInspectorDraft(field,{path:hud,revision:{},save:async()=>{secondWrites++;return true;}});
  session.trackInspectorWrite(hud,write);
  assert(session.saving);
  assert.equal(session.close([hud],()=>true),false);
  assert.throws(()=>session.prepareClose(()=>true),/DOCUMENT_CLOSE_PENDING/u);
  const pending=session.saveInspectorDrafts(hud);
  session.setInspectorDraft(field,null);
  finish(true);
  assert.equal(await pending,true);
  assert.equal(secondWrites,0);
  assert.equal(session.close([hud],()=>{throw Error('successful save must clear dirty state');}),true);
});

void test('Save-and-run uses the selected Inspector draft and never dispatches a rejected edit', async () => {
  const session = new DocumentSession([{path:hud,title:hud,kind:'scene-2d',pinned:true}]);
  const handoff = new SourceHandoffCoordinator();
  const field = {};
  let dispatched = 0, accepted = false;
  session.setInspectorDraft(field, {path:hud, revision:{}, save:async () => {
    if (accepted) session.setInspectorDraft(field,null);
    return accepted;
  }});
  const run=()=>handoff.run(session,process.cwd(),'运行',{
    choose:async prompt=>{assert.equal(prompt.dirty,1);return 'save';},
    save:async()=>{throw Error('scene Inspector uses its semantic save');},
  },async()=>{dispatched++;return true;});
  await assert.rejects(run(), /SOURCE_HANDOFF_SAVE_REJECTED/u);
  assert.equal(dispatched,0);
  accepted=true;
  assert.equal(await run(),true);
  assert.equal(dispatched,1);
});
function sessionWithDrafts() {
  const session = new DocumentSession(
    [score, hud].map((path) => ({
      path,
      title: path.split('/').at(-1)!,
      kind: 'code',
      pinned: true,
    })),
  );
  for (const [path, source] of [
    [score, 'const points = 1;'],
    [hud, 'const label = "Score";'],
  ] as const) {
    session.installRead(path, session.generation(path), {
      source,
      hash: 'base-' + path,
    });
  }
  session.updateBuffers((buffers) => ({
    ...buffers,
    [score]: { ...buffers[score]!, source: 'const points = 10;' },
  }));
  return session;
}

void test('project replacement refreshes the clean hit and preserves the unrelated draft for saving', async () => {
  const session = sessionWithDrafts();
  const draft = session.getSnapshot().buffers[score]!;
  const updated = { source: 'const label = "Points";', hash: 'updated' };
  await session.replaceText(
    'Score',
    'Points',
    async () => [hud],
    async (path) => {
      assert.equal(path, hud);
      return updated;
    },
  );
  assert.deepEqual(session.getSnapshot().buffers[hud], {
    source: updated.source,
    savedSource: updated.source,
    baseHash: updated.hash,
  });
  assert.equal(session.getSnapshot().buffers[score], draft);
  assert(
    await session.save(score, draft, async () => ({
      source: draft.source,
      hash: 'saved',
    })),
  );
});

void test('a matched draft keeps typing during replacement and can save against the replaced disk bytes', async () => {
  const session = sessionWithDrafts();
  const submitted = Promise.withResolvers<readonly string[]>();
  const operation = session.replaceText(
    'points',
    'total',
    () => submitted.promise,
    async () => ({ source: 'const total = 1;', hash: 'replaced' }),
  );
  session.updateBuffers((buffers) => ({
    ...buffers,
    [score]: { ...buffers[score]!, source: 'const points = 12;' },
  }));
  submitted.resolve([score]);
  await operation;
  const draft = session.getSnapshot().buffers[score]!;
  assert.deepEqual(draft, {
    source: 'const total = 12;',
    savedSource: 'const total = 1;',
    baseHash: 'replaced',
  });
  assert(
    await session.save(score, draft, async () => ({
      source: draft.source,
      hash: 'saved',
    })),
  );
});

void test('a conflicting disk revision stays visible without consuming the draft', async () => {
  const session = sessionWithDrafts();
  const draft = session.getSnapshot().buffers[score]!;
  await session.replaceText(
    'points',
    'total',
    async () => [score],
    async () => ({ source: 'const total = 7;', hash: 'external' }),
  );
  assert.deepEqual(session.getSnapshot().buffers[score], {
    ...draft,
    externalConflict: true,
    externalSource: 'const total = 7;',
    externalHash: 'external',
  });
});

void test('replacement invalidates a pending open without tracking other closed files', async () => {
  const session = sessionWithDrafts();
  const opening = 'scripts/opening.ts';
  const unopened = 'scripts/unopened.ts';
  const release = Promise.withResolvers<void>();
  const pending = session.openFile(opening, async (generation) => {
    await release.promise;
    assert.equal(session.isCurrent(opening, generation), false);
  });
  const before = session.generation(unopened);
  await session.replaceText(
    'points',
    'total',
    async () => [opening, unopened],
    () => assert.fail('closed-file read'),
  );
  assert.equal(session.generation(unopened), before);
  release.resolve();
  await pending;
});

void test('move transfers the latest draft, selection and save baseline, and retires old reads', async () => {
  const session = sessionWithDrafts();
  const generation = session.generation(score);
  const persisted = Promise.withResolvers<void>();
  const operation = session.moveFile(score, moved, () => persisted.promise);
  session.updateBuffers((buffers) => ({
    ...buffers,
    [score]: { ...buffers[score]!, source: 'const points = 11;' },
  }));
  const latest = session.getSnapshot().buffers[score]!;
  assert.equal(
    await session.save(score, latest, () => assert.fail('old-path write')),
    false,
  );
  assert.throws(
    () => session.prepareClose(() => true),
    /DOCUMENT_CLOSE_PENDING/,
  );
  persisted.resolve();
  await operation;
  const { activeDocument, documents, buffers } = session.getSnapshot();
  assert.equal(activeDocument, moved);
  assert.deepEqual(documents[0], {
    path: moved,
    title: 'renamed.ts',
    kind: 'code',
    pinned: true,
  });
  assert.equal(buffers[score], undefined);
  assert.equal(buffers[moved], latest);
  assert.equal(
    session.installRead(score, generation, { source: 'stale', hash: 'stale' }),
    false,
  );
  assert(
    await session.save(moved, latest, async () => ({
      source: latest.source,
      hash: 'saved',
    })),
  );
});

void test('a failed move keeps the original draft and an overlapping save prevents disk mutation', async () => {
  const session = sessionWithDrafts();
  const before = session.getSnapshot();
  await assert.rejects(
    session.moveFile(score, moved, async () => {
      throw Error('denied');
    }),
    /denied/,
  );
  assert.equal(session.getSnapshot(), before);
  await assert.rejects(
    session.moveFile(score, hud, () => assert.fail('overwrote another tab')),
    /DOCUMENT_DESTINATION_OPEN/,
  );
  const draft = before.buffers[score]!;
  const persisted = Promise.withResolvers<{ source: string; hash: string }>();
  const save = session.save(score, draft, () => persisted.promise);
  await assert.rejects(
    session.moveFile(score, moved, () => assert.fail('move raced a save')),
    /DOCUMENT_WRITE_PENDING/,
  );
  persisted.resolve({ source: draft.source, hash: 'saved' });
  assert(await save);
});

void test('a renamed draft changing editor type stays editable as source at the destination', async () => {
  const session = sessionWithDrafts();
  session.updateDocuments((tabs) =>
    tabs.map((tab) =>
      tab.path === score ? { ...tab, kind: 'material' } : tab,
    ),
  );
  const draft = session.getSnapshot().buffers[score]!;
  await session.moveFile(score, moved, () => Promise.resolve('animation'));
  const snapshot = session.getSnapshot();
  assert.equal(snapshot.documents[0]!.kind, 'code');
  assert.equal(snapshot.buffers[moved], draft);
  assert(
    await session.save(moved, draft, async () => ({
      source: draft.source,
      hash: 'saved',
    })),
  );
});

void test('a retired session ignores a late move or replacement receipt', async () => {
  for (const kind of ['move', 'replace'] as const) {
    const session = sessionWithDrafts();
    const before = session.getSnapshot();
    const persisted = Promise.withResolvers<void>();
    const pending =
      kind === 'move'
        ? session.moveFile(score, moved, () => persisted.promise)
        : session.replaceText(
            'points',
            'total',
            async () => {
              await persisted.promise;
              return [score];
            },
            () => assert.fail('read retired project'),
          );
    session.dispose();
    session.activate();
    persisted.resolve();
    await pending;
    assert.equal(session.getSnapshot(), before);
  }
});
