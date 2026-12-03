import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { StudioCommandRegistry } from './studio-command-registry.ts';

const scene = 'scenes/main.game.json';
const edit = {
  scene, objectId: 'pong:camera', componentId: 'pong:camera/camera',
  expectedData: { zoom: 1, primary: true }, data: { zoom: 2, primary: true },
};
const windows = { skip: process.platform !== 'win32' };

function project(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'scene-resource-save-'));
  cpSync('fixtures/authoring/pong-2d', root, { recursive: true });
  const owner = new StudioCommandRegistry({ projectRoot: root, kernelCliPath: join(root, 'unused') });
  t.after(() => { owner.dispose(); rmSync(root, { recursive: true, force: true }); });
  const target = join(root, scene);
  return { root, owner, target, bytes: () => readFileSync(target) };
}

// Pause one real descriptor. In the open case the kernel has granted the handle,
// but its JS promise is still pending. In the close case the read is already over.
function holdScene(t: TestContext, fixture: ReturnType<typeof project>, stage: 'open' | 'open-fails' | 'close') {
  const held = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const open = fs.open;
  let first = true;
  const mock = t.mock.method(fs, 'open', async (...args: Parameters<typeof open>) => {
    const fd = await open(...args);
    if (!first || args[0] !== fixture.target) return fd;
    first = false;
    if (stage !== 'close') {
      held.resolve();
      await release.promise;
      if (stage === 'open-fails') {
        await fd.close();
        throw Object.assign(new Error('failed opening scene'), { code: 'EIO' });
      }
    } else {
      const close = fd.close.bind(fd);
      fd.close = async () => { held.resolve(); await release.promise; await close(); };
    }
    return fd;
  });
  syncBuiltinESMExports();
  const read = fixture.owner.readSceneResourceContext(scene).then(
    () => undefined, (error: Error & { code?: string }) => error.code,
  );
  const done = async () => {
    release.resolve();
    try { return await read; }
    finally { mock.mock.restore(); syncBuiltinESMExports(); }
  };
  return { held: held.promise, done };
}

function idleDisk(root: string) {
  assert(!existsSync(join(root, '.aigame/local/workspace-write.lock')));
  assert(!existsSync(join(root, '.aigame/local/pending-workspace-transaction.json')));
}

await test('a Windows Inspector save waits for its scene open, without holding the write lock or delaying another project', windows, async t => {
  const a = project(t), b = project(t);
  const before = a.bytes(), otherBefore = b.bytes();
  const reader = holdScene(t, a, 'open');
  await reader.held;
  const save = a.owner.executeAsync('scene.component.update', edit).then(r => r.changed, (e: Error) => e);
  const otherSave = b.owner.executeAsync('scene.component.update', edit).then(r => r.changed, (e: Error) => e);
  try {
    await setImmediate();
    assert.notDeepEqual(b.bytes(), otherBefore);
    idleDisk(a.root);
    assert.deepEqual(a.bytes(), before);
  } finally { await reader.done(); }
  assert.equal(await save, true);
  assert.equal(await otherSave, true);
  const saved = a.bytes();
  assert.notDeepEqual(saved, before);
  assert.equal(a.owner.snapshot().history.transactionCount, 1);
  await a.owner.executeAsync('history.undo', {});
  assert.deepEqual(a.bytes(), before);
  await a.owner.executeAsync('history.redo', {});
  assert.deepEqual(a.bytes(), saved);
});

await test('a Windows undo waits for descriptor close and succeeds when the resource read becomes stale', windows, async t => {
  const p = project(t), before = p.bytes();
  await p.owner.executeAsync('scene.component.update', edit);
  const saved = p.bytes();
  const reader = holdScene(t, p, 'close');
  await reader.held;
  const undo = p.owner.executeAsync('history.undo', {}).then(r => r.changed, (e: Error) => e);
  try {
    await setImmediate();
    idleDisk(p.root);
    assert.deepEqual(p.bytes(), saved);
  } finally { assert.equal(await reader.done(), 'SCENE_RESOURCE_CONTEXT_STALE'); }
  assert.equal(await undo, true);
  assert.deepEqual(p.bytes(), before);
});

await test('a failed scene open releases a waiting Windows Inspector save', windows, async t => {
  const p = project(t), before = p.bytes();
  const reader = holdScene(t, p, 'open-fails');
  await reader.held;
  const save = p.owner.executeAsync('scene.component.update', edit).then(r => r.changed, (e: Error) => e);
  assert.equal(await reader.done(), 'SCENE_RESOURCE_CONTEXT_READ');
  assert.equal(await save, true);
  assert.notDeepEqual(p.bytes(), before);
  idleDisk(p.root);
});

for (const reason of ['request is cancelled', 'workspace is retired'] as const) {
  await test(`a pending Windows Inspector save does not commit when its ${reason}`, windows, async t => {
    const p = project(t), before = p.bytes(), abort = new AbortController();
    const reader = holdScene(t, p, 'open');
    await reader.held;
    const save = p.owner.executeAsync('scene.component.update', edit, { signal: abort.signal });
    const rejected = assert.rejects(save, reason === 'request is cancelled' ? { name: 'AbortError' } : { code: 'WORKSPACE_CLOSED' });
    if (reason === 'request is cancelled') abort.abort(); else p.owner.dispose();
    await reader.done();
    await rejected;
    assert.deepEqual(p.bytes(), before);
    idleDisk(p.root);
  });
}
