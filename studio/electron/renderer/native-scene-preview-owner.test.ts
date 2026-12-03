import assert from 'node:assert/strict';
import test from 'node:test';
import { NativeScenePreviewOwner } from './native-scene-preview-owner.ts';
import type {
  SceneRenderPreview,
  SceneRenderRetired,
  SceneTransformEdit,
} from '../../contracts/scene-render-preview.ts';

type Input = ConstructorParameters<typeof NativeScenePreviewOwner>[0];
const A = 'a'.repeat(64),
  B = 'b'.repeat(64),
  C = 'c'.repeat(64),
  S = 'd'.repeat(64);
const path = 'scenes/main.game.json';
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function fixture(
  overrides: Partial<Input['api']> = {},
  commit?: Input['commit'],
) {
  const calls: { kind: string; request: unknown }[] = [];
  const chosen: unknown[] = [];
  let retired: ((e: SceneRenderRetired) => void) | undefined;
  const image = (
    id: string,
    sourceHash: string,
    geometry = true,
  ): SceneRenderPreview => ({
    kind: 'scene-render-preview',
    requestId: id,
    path,
    sourceHash,
    snapshotHash: S,
    stateHash: C,
    width: 960,
    height: 540,
    dataUrl: 'data:image/png;base64,AA==',
    selectionView: { viewProjection: matrix, inverseViewProjection: matrix },
    observerCamera: null,
    ...(geometry
      ? {
          selectionGeometry: {
            version: 'scene-selection/1' as const,
            shapes: [],
            unavailableDraws: 0,
          },
        }
      : {}),
  });
  const ok = <T>(value: T) => ({ ok: true as const, value });
  const api: Input['api'] = {
    sceneRenderPreview: async (r) => {
      calls.push({ kind: 'open', request: r });
      return ok(image(r.requestId, r.expectedSourceHash));
    },
    sceneRenderView: async (r) => {
      calls.push({ kind: 'view', request: r });
      return ok(image(r.requestId, r.expectedSourceHash, false));
    },
    sceneRenderTransform: async (r) => {
      calls.push({ kind: 'transform', request: r });
      return ok(image(r.requestId, r.expectedSourceHash));
    },
    sceneRenderSource: async (r) => {
      calls.push({ kind: 'source', request: r });
      return ok({
        kind: 'source-adopted',
        image: image(r.requestId, r.nextSourceHash),
        reusedFrame: true,
      });
    },
    sceneRenderPick: async (r) =>
      ok({
        requestId: r.requestId,
        path,
        sourceHash: r.expectedSourceHash,
        snapshotHash: S,
        stateHash: C,
        frameSequence: r.frameSequence,
        objectId: 'one',
        unavailableDraws: 0,
        trianglesTested: 1,
        queryMs: 0,
      }),
    modelResourcePreviewCancel: async (id) => {
      calls.push({ kind: 'cancel', request: id });
      return ok(true);
    },
    onSceneRenderRetired: (handler) => {
      retired = handler;
      return () => {
        retired = undefined;
      };
    },
    ...overrides,
  };
  const owner = new NativeScenePreviewOwner({
    api,
    root: 'D:/fixture',
    path,
    publish: () => {},
    choose: (...args) => chosen.push(args),
    known: () => true,
    commit: commit ?? (async () => {}),
  });
  return {
    owner,
    calls,
    chosen,
    image,
    ok,
    retire: (e: SceneRenderRetired) => retired?.(e),
  };
}
const edit: SceneTransformEdit = {
  objectId: 'one',
  tool: 'move',
  delta: { x: 1, y: 0, z: 0 },
};

void test('missing or invalid native camera retires the preview without accepting its image', async () => {
  for (const invalid of [undefined, {id: 'test:camera', space: '3d', primary: true, worldMatrix: Array(16).fill(0)}]) {
    const f = fixture({sceneRenderPreview: async r => f.ok({...f.image(r.requestId, r.expectedSourceHash), observerCamera: invalid as never})});
    f.owner.source(A);
    await settle();
    assert.equal(f.owner.state.status, 'error');
    assert.equal(f.owner.state.result, undefined);
    assert.equal(f.owner.canView, false);
    assert.equal(f.calls.filter(c => c.kind === 'cancel').length, 1);
    f.owner.dispose();
  }
});

void test('pending metadata preserves the owner/image, freezes interaction, then adopts source without admission', async () => {
  const f = fixture();
  f.owner.source(A);
  await settle();
  const initial = f.owner.state.result;
  f.owner.source(undefined);
  assert.equal(f.owner.state.status, 'revalidating');
  assert.equal(f.owner.state.result, initial);
  assert.equal(f.owner.canView, false);
  f.owner.view(matrix);
  assert.equal(f.owner.beginTransform(), false);
  f.owner.source(B);
  await settle();
  assert.equal(f.owner.state.result?.sourceHash, B);
  assert.equal(f.owner.state.status, 'ready');
  assert.deepEqual(
    f.calls.map((x) => x.kind),
    ['open', 'source'],
  );
  f.owner.source(undefined);
  f.owner.source(B);
  await settle();
  assert.equal(
    f.calls.filter((x) => x.kind === 'source').length,
    2,
    'same scene hash still rechecks metadata after loading',
  );
  f.owner.dispose();
});

void test('source validation waits for selection and does not apply a result from the previous source', async () => {
  const gate = deferred<Awaited<ReturnType<Input['api']['sceneRenderPick']>>>();
  const f = fixture({ sceneRenderPick: () => gate.promise });
  f.owner.source(A);
  await settle();
  const pick = f.owner.pick([20, 20], false);
  f.owner.source(undefined);
  f.owner.source(B);
  await settle();
  assert.equal(f.calls.filter((x) => x.kind === 'source').length, 0);
  const id = f.owner.state.result!.requestId;
  gate.resolve(
    f.ok({
      requestId: id + '_p1',
      path,
      sourceHash: A,
      snapshotHash: S,
      stateHash: C,
      frameSequence: 0,
      objectId: 'one',
      unavailableDraws: 0,
      trianglesTested: 1,
      queryMs: 0,
    }),
  );
  await pick;
  await settle();
  assert.equal(f.owner.state.result?.sourceHash, B);
  assert.deepEqual(f.chosen, []);
  f.owner.dispose();
});

void test('one active and latest transform coalesce; final preview precedes a single guarded commit', async () => {
  const gate =
    deferred<Awaited<ReturnType<Input['api']['sceneRenderTransform']>>>();
  let request: Parameters<Input['api']['sceneRenderTransform']>[0] | undefined;
  let count = 0;
  const commits: unknown[] = [];
  const f = fixture(
    {
      sceneRenderTransform: async (r) => {
        ++count;
        request ??= r;
        return count === 1
          ? gate.promise
          : f.ok(f.image(r.requestId, r.expectedSourceHash));
      },
    },
    async (...args) => {
      commits.push(args);
      f.owner.source(undefined);
    },
  );
  f.owner.source(A);
  await settle();
  assert.equal(f.owner.beginTransform(), true);
  f.owner.transform(edit);
  await settle();
  for (let i = 0; i < 24; i++)
    f.owner.transform({ ...edit, delta: { x: i + 2, y: 0, z: 0 } });
  f.owner.transform(edit, 'commit');
  assert.equal(count, 1);
  assert.equal(commits.length, 0);
  gate.resolve(f.ok(f.image(request!.requestId, A)));
  await settle();
  await settle();
  assert.equal(count, 2);
  assert.deepEqual(commits, [[edit, A]]);
  assert.equal(f.owner.state.status, 'revalidating');
  f.owner.source(B);
  await settle();
  assert.equal(f.owner.state.transforming, false);
  assert.equal(f.owner.state.status, 'ready');
  assert.equal(f.calls.filter((x) => x.kind === 'open').length, 1);
  f.owner.dispose();
});

void test('only explicit readmission reopens, and restores the private observation', async () => {
  const f = fixture({
    sceneRenderSource: async (r) => {
      f.retire({ previewId: r.previewId, sourceHash: A });
      return f.ok({
        kind: 'source-readmission',
        requestId: r.requestId,
        path,
        previousSourceHash: A,
        sourceHash: B,
      });
    },
  });
  f.owner.source(A);
  await settle();
  f.owner.view(matrix);
  await settle();
  f.owner.source(B);
  await settle();
  await settle();
  assert.equal(f.owner.state.status, 'ready');
  assert.equal(f.owner.state.result?.sourceHash, B);
  assert.equal(f.calls.filter((x) => x.kind === 'open').length, 2);
  assert.equal(f.calls.filter((x) => x.kind === 'view').length, 2);
  assert.equal(f.calls.filter((x) => x.kind === 'cancel').length, 1);
  f.owner.dispose();
});

void test('obsolete queued work does not hide an active protocol failure or retry admission', async () => {
  const gate = deferred<Awaited<ReturnType<Input['api']['sceneRenderView']>>>();
  const f = fixture({ sceneRenderView: () => gate.promise });
  f.owner.source(A);
  await settle();
  f.owner.view(matrix);
  await settle();
  f.owner.source(B);
  gate.resolve(f.ok(f.image('wrong-request', A, false)));
  await settle();
  await settle();
  assert.equal(f.owner.state.status, 'error');
  assert.equal(f.calls.filter((x) => x.kind === 'open').length, 1);
  assert.equal(f.calls.filter((x) => x.kind === 'source').length, 0);
  f.owner.source(B);
  assert.equal(f.owner.state.status, 'error');
  f.owner.dispose();
});

void test('retirement or disposal does not accept a late source handoff', async () => {
  const gate =
    deferred<Awaited<ReturnType<Input['api']['sceneRenderSource']>>>();
  let req: Parameters<Input['api']['sceneRenderSource']>[0] | undefined;
  const f = fixture({
    sceneRenderSource: (r) => {
      req = r;
      return gate.promise;
    },
  });
  f.owner.source(A);
  await settle();
  f.owner.source(B);
  await settle();
  f.retire({
    previewId: req!.previewId,
    sourceHash: A,
    error: 'failed session',
  });
  assert.equal(f.owner.state.status, 'error');
  gate.resolve(
    f.ok({
      kind: 'source-adopted',
      image: f.image(req!.requestId, B),
      reusedFrame: true,
    }),
  );
  await settle();
  assert.equal(f.owner.state.result?.sourceHash, A);
  assert.equal(f.owner.state.status, 'error');
  f.owner.dispose();
});
