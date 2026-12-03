import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build, transform } from 'esbuild';
import { animationResourceKey } from '../../studio/electron/renderer/animation-resource-loader.ts';
import { createViewportResourceTargets } from '../../studio/electron/renderer/viewport-resource-targets.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
import { hashFile, runEngineGate } from './evidence.ts';

const beforePath = 'artifacts/engine-functional/R16/viewport-resource-targets/run-zrXRFQ/result.json';
const before = JSON.parse(readFileSync(beforePath, 'utf8'));
const originalPath = resolve(beforePath, '..', before.sourceSnapshots['studio/electron/renderer/EngineViewport.tsx']);
assert.equal(hashFile(originalPath), before.hashes['studio/electron/renderer/EngineViewport.tsx']);
const original = readFileSync(originalPath, 'utf8');
const blocks = ['objTargets', 'animationTargets', 'modelTargets'].map(name => {
  const start = original.indexOf('  const ' + name + ' = JSON.stringify(');
  assert(start >= 0);
  return original.slice(start, original.indexOf('  useEffect(', start));
}).join('');
const code = await transform(blocks + 'return {objTargets,animationTargets,modelTargets};', { loader: 'ts' });
// oxlint-disable-next-line typescript/no-implied-eval -- Execute only the hash-verified original component expressions as the independent oracle.
const oracle = new Function('snapshot', 'viewportVisible', 'animationResourceKey', code.code) as
  (snapshot: RuntimeRenderSnapshot, visible: boolean, key: typeof animationResourceKey) => ReturnType<ReturnType<typeof createViewportResourceTargets>>;
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') { Object.values(value).forEach(frozen); Object.freeze(value); }
  return value;
}
// Selector fixtures exercise every consumed field; downstream loaders retain admission authority.
function fixture() {
  const asset = (id: string, path: string) => ({ id, projectPath: path, sourceHash: 'source-' + id, derivedHash: 'derived-' + id });
  const animation = { schemaVersion: '1.0.0', sourcePath: 'animations/clip.json', descriptorPath: 'animations/rig.json', skinId: 'skin:one' };
  return { protocolVersion: '3.0.0-preview.1', kind: 'render.snapshot', sessionId: 'session:one', generation: 1, sequence: 1, tick: 1,
    payload: { activeSceneId: 'scene:one', cameras: [], lights: [], resources: [], controller: { catalog: { version: 1 } },
      drawables: [
        { visible: true, asset: asset('z', 'models/Z.GLB'), animation, constraints: { constraintPath: 'c.json', constraintHash: 'c', sourceHash: 's' }, morph: { weights: [0.2] }, animationLod: { selected: 1 }, boneLod: { selected: 2 } },
        { visible: true, asset: asset('a', 'models/a.glb') },
        { visible: true, asset: asset('o', 'models/a.OBJ') },
        { visible: true, asset: asset('o-copy', 'models/a.OBJ') },
        { visible: false, asset: asset('hidden', 'models/hidden.glb'), animation },
        { visible: true, asset: asset('image', 'images/p.png') },
        { visible: true },
      ],
    } };
}
const snapshot = (value: unknown) => value as RuntimeRenderSnapshot;
const deps = await build({ entryPoints: [process.argv[1]!], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, metafile: true, logLevel: 'silent' });
await runEngineGate('R16', 'r16-viewport-resource-target-reuse/1', 'viewport-target-selection', 'SELECTION_WORK_AND_INVALIDATION_NOT_RSS', [
  { id: 'original-expression-oracle-order-fields-dedup-and-warm-reuse', run() {
    const select = createViewportResourceTargets(), value = snapshot(frozen(fixture()));
    const first = select(value, true, 'project:a');
    assert.deepEqual(first, oracle(value, true, animationResourceKey)); assert(Object.isFrozen(first));
    for (let tick = 2; tick <= 601; tick++) assert.equal(select({ ...value, tick, sequence: tick }, true, 'project:a'), first);
    assert.deepEqual(JSON.parse(first.modelTargets).map((t: { resourceId: string }) => t.resourceId), ['a', 'z']);
    const duplicate = fixture(); duplicate.payload.drawables.push(structuredClone(duplicate.payload.drawables[0]!));
    assert.deepEqual(select(snapshot(frozen(duplicate)), true), oracle(snapshot(duplicate), true, animationResourceKey));
    const fallback = fixture();
    delete (fallback.payload.drawables[0]!.asset as { derivedHash?: string }).derivedHash;
    const fallbackResult = select(snapshot(frozen(fallback)), true);
    assert.deepEqual(fallbackResult, oracle(snapshot(fallback), true, animationResourceKey));
    assert.equal(JSON.parse(fallbackResult.modelTargets)[1].expectedArtifactHash, 'source-z');
    return { warmUpdates: 600, originalExpressions: true, completeAnimationFields: true };
  } },
  { id: 'resource-controller-visibility-project-session-generation-invalidation', run() {
    const select = createViewportResourceTargets(); let value = snapshot(frozen(fixture())); let result = select(value, true, 'project:a');
    const change = (next: RuntimeRenderSnapshot, project = 'project:a') => {
      const selected = select(next, true, project); assert.notEqual(selected, result);
      assert.deepEqual(selected, oracle(next, true, animationResourceKey)); value = next; result = selected;
    };
    change({ ...value, generation: 2 }); change({ ...value, sessionId: 'session:two' }); change(value, 'project:b');
    const controller = structuredClone(fixture()); controller.payload.controller.catalog.version = 2; change(snapshot(frozen(controller)));
    const replaced = fixture(); replaced.payload.drawables[0]!.asset!.derivedHash = 'new-content'; change(snapshot(frozen(replaced)));
    const hidden = select(value, false, 'project:a'); assert.deepEqual(hidden, oracle(value, false, animationResourceKey));
    assert.notEqual(select(value, true, 'project:a'), result);
    const empty = fixture(); empty.payload.drawables = []; assert.deepEqual(select(snapshot(frozen(empty)), true), oracle(snapshot(empty), true, animationResourceKey));
    return { invalidations: ['generation', 'session', 'project', 'catalog', 'content', 'hidden-restored', 'empty'] };
  } },
  { id: 'mutable-shallow-frozen-and-accessor-inputs-never-reuse-stale-results', run() {
    for (const shallow of [false, true]) {
      const select = createViewportResourceTargets(), value = fixture();
      if (shallow) Object.freeze(value.payload.drawables);
      let previous = select(snapshot(value), true);
      for (const hash of ['one', 'two']) {
        value.payload.drawables[0]!.asset!.derivedHash = hash;
        const current = select(snapshot(value), true); assert.notEqual(current, previous);
        assert.deepEqual(current, oracle(snapshot(value), true, animationResourceKey)); previous = current;
      }
    }
    const select = createViewportResourceTargets(), value = fixture(); let hash = 'accessor-a';
    Object.defineProperty(value.payload.drawables[0]!.asset!, 'derivedHash', { get: () => hash, enumerable: true });
    frozen(value); const first = select(snapshot(value), true); hash = 'accessor-b';
    const second = select(snapshot(value), true); assert.notEqual(first, second); assert.notEqual(first.modelTargets, second.modelTargets);
    assert.deepEqual(second, oracle(snapshot(value), true, animationResourceKey));
    const hidden = fixture();
    Object.defineProperty(hidden.payload.drawables, 'hidden', { value: { mutable: true }, enumerable: false });
    frozen(hidden);
    assert.notEqual(select(snapshot(hidden), true), select(snapshot(hidden), true));
    assert.deepEqual(select(snapshot(hidden), true), oracle(snapshot(hidden), true, animationResourceKey));
    return { mutable: true, shallowFrozen: true, accessor: true, hiddenReference: true };
  } },
  { id: 'serialization-errors-propagate-and-owner-recovers', run() {
    const select = createViewportResourceTargets(), valid = snapshot(frozen(fixture()));
    select(valid, true);
    const bad = fixture(); Object.assign(bad.payload.drawables[0]!.morph!, { invalid: BigInt(1) });
    assert.throws(() => oracle(snapshot(bad), true, animationResourceKey), TypeError);
    assert.throws(() => select(snapshot(bad), true), TypeError);
    assert.deepEqual(select(valid, true), oracle(valid, true, animationResourceKey));
    return { failure: 'Original JSON BigInt rejection', recovery: true };
  } },
], [...Object.keys(deps.metafile.inputs), beforePath, originalPath, 'docs/testing/R16-VIEWPORT-RESOURCE-TARGET-REUSE.json']);
