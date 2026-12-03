import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sceneModelDemand } from './scene-model-demand.ts';
import { ModelResourceLoader, type ResourceLoadState } from './model-resource-loader.ts';
import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import type { ModelResourcePreview, ModelResourcePreviewRequest } from '../model-import-preview-requests.ts';
const target = { resourceId: 'mesh:test', expectedArtifactHash: 'a'.repeat(64) };
const navigation = { yaw: 0, pitch: 0, distance: 1, panX: 0, panY: 0 };
const metadata = { bounds: { min: [-.5, -.5, -.5], max: [.5, .5, .5] }, outline: 0 };
function fixture(x = 0, z = -5): RuntimeRenderSnapshot {
  return { sessionId: 'scene:test', generation: 1, sequence: 1, tick: 0, payload: {
    cameras: [{ id: 'camera:test', space: '3d', primary: true, near: .1, far: 100, verticalFovRadians: Math.PI / 3,
      transform3d: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } }],
    lights: [], resources: [], drawables: [{ id: 'mesh:draw', objectId: 'object:test', visible: true, space: '3d', primitive: 'mesh3d',
      transform3d: { position: [x, 0, z], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
      asset: { id: target.resourceId, sourceHash: target.expectedArtifactHash, projectPath: 'model.glb', kind: 'mesh' } }],
  } } as unknown as RuntimeRenderSnapshot;
}
const demand = (snapshot: RuntimeRenderSnapshot, selected = new Set<string>(), nav = navigation) => sceneModelDemand(snapshot, nav, 640, 480, selected);
void test('exact geometry boundaries, shared instances, navigation and selection determine demand', () => {
  assert(demand(fixture())(target, metadata));
  assert(!demand(fixture(100))(target, metadata));
  assert(demand(fixture(100), new Set(['object:test']))(target, metadata));
  assert(demand(fixture(100))(target, { ...metadata, bounds: { min: [-101, -.5, -.5], max: [-99, .5, .5] } }));
  const original = fixture(100), shared = { ...original, payload: { ...original.payload, drawables: [...original.payload.drawables, fixture().payload.drawables[0]] } };assert(demand(shared)(target, metadata));
  assert(!demand(fixture(0, 5))(target, metadata));
  assert(demand(fixture(0, 5), new Set(), { ...navigation, yaw: Math.PI })(target, metadata));
});
void test('unknown bounds stay resident, invalid bounds fail, deformed and LOD dependencies stay conservative', () => {
  assert(demand(fixture(100))(target, { bounds: null, outline: 0 }));
  assert.throws(() => demand(fixture(100))(target, { ...metadata, bounds: { min: [NaN, 0, 0], max: [1, 1, 1] } }), /INVALID/);
  for (const field of ['animation', 'morph', 'resourceLod']) {
    let source = fixture(100);
    // Animation/morph presence pins geometry; LOD uses its real detached-reference contract.
    if (field === 'resourceLod') {
      const asset = source.payload.drawables[0].asset!;
      source = { ...source, payload: { ...source.payload, drawables: [{ ...source.payload.drawables[0],
        resourceLod: { version: 'native-static-mesh-lod/1', resources: [asset,
          { ...asset, id: 'mesh:coarse', projectPath: 'coarse.glb' }] } }] } };
    }
    else Object.assign(source.payload.drawables[0], { [field]: {} });
    assert(demand(source)(target, metadata), field);
  }
});

void test('off-camera shadow casters remain resident, and outlines expand real geometry bounds', () => {
  let source = fixture(100);
  assert(!demand(source)(target, metadata));
  source = { ...source, payload: { ...source.payload, lights: [{ id: 'light:test', objectId: 'object:light', kind: 'directional', direction: [0, -1, 0],
    shadow: { version: 1, center: [100, 0, -5], radius: 5, resolution: 256, bias: .005 }, color: [1, 1, 1, 1], intensity: 1 }] } };
  assert(demand(source)(target, metadata));
  assert(demand(fixture(100))(target, { ...metadata, outline: 101 }));
});

const flush = () => new Promise<void>(resolve => setImmediate(resolve));
const reply = (request: ModelResourcePreviewRequest): ModelResourcePreview => ({ ...request,
  artifactHash: request.expectedArtifactHash, preview: { images: [], draw: { textures: [],
    geometry: { bounds: metadata.bounds, meshes: [], materials: [] } } } }) as unknown as ModelResourcePreview;
void test('offscreen source stays private and bounded; warm return skips import, refresh invalidates it', async () => {
  let states: ResourceLoadState[] = [], loads = 0, decoded = 0, closed = 0;
  const loader = new ModelResourceLoader({ load: async request => { loads++;return reply(request); }, cancel() {} }, v => { states = v; }, async () => {
    decoded++;return { bindings: new Map(), close() { closed++; } };
  }, 2);
  loader.setDemand(() => false);loader.setTargets([target]);await flush();
  assert.equal(loads, 1);assert.equal(decoded, 0);assert.equal(states[0].status, 'deferred');assert(!states[0].data);assert(!states[0].textures);
  assert(!('prepared' in states[0]));assert(!('usage' in states[0]));
  loader.setDemand(() => false);await flush();assert.equal(loads, 1);
  loader.setDemand(() => true);await flush();assert.equal(loads, 1);assert.equal(decoded, 1);assert.equal(states[0].status, 'ready');
  loader.setDemand(() => false);assert.equal(closed, 1);assert(!states[0].data);assert(!states[0].textures);
  loader.setDemand(() => true);await flush();assert.equal(loads, 1);assert.equal(decoded, 2);
  loader.setDemand(() => false);assert.equal(closed, 2);
  loader.refresh();await flush();assert.equal(loads, 2);assert.equal(decoded, 2);assert.equal(states[0].status, 'deferred');
  loader.dispose();assert.equal(closed, 2);
});

// These fixtures exercise accounting without allocating hundreds of MiB. They
// cannot reach the real geometry decoder and do not qualify model admission.
function budgetReply(request: ModelResourcePreviewRequest, payloadMiB = 0, decodedMiB = 0): ModelResourcePreview {
  const data = reply(request), mib = 1024 * 1024;
  return { ...data, preview: { ...data.preview,
    images: decodedMiB ? [{ sha256: 'c'.repeat(64), bytes: new Uint8Array(), decodedBytes: decodedMiB * mib }] : [],
    draw: { ...data.preview.draw, geometry: { ...data.preview.draw.geometry,
      meshes: [{ positions: { length: payloadMiB * mib / 8 }, normals: [], uvs: [], indices: [] }] } } } } as unknown as ModelResourcePreview;
}
void test('payload budget evicts oldest offscreen source, keeps active/visible owners, and rejects excess', async () => {
  const targets = ['a', 'b', 'c'].map(id => ({ ...target, resourceId: `mesh:${id}` }));
  const calls = new Map<string, number>();let states: ResourceLoadState[] = [], closes = 0;
  const loader = new ModelResourceLoader({ load: async request => {
    calls.set(request.resourceId, (calls.get(request.resourceId) ?? 0) + 1);return budgetReply(request, 100);
  }, cancel() {} }, v => { states = v; }, async () => ({ bindings: new Map(), close() { closes++; } }));
  loader.setDemand(() => false);loader.setTargets(targets);await flush();
  assert(states.every(s => s.status === 'deferred'));
  loader.setDemand(t => t.resourceId === 'mesh:b');await flush();assert.equal(calls.get('mesh:b'), 1);
  loader.setDemand(t => t.resourceId !== 'mesh:c');await flush();
  assert.equal(calls.get('mesh:a'), 2);assert.equal(calls.get('mesh:b'), 1);
  assert(states.filter(s => s.status === 'ready').length === 2);
  loader.setDemand(() => true);await flush();
  assert.equal(calls.get('mesh:c'), 2);assert.equal(states[2].status, 'error');assert.match(states[2].message!, /payload 256 MiB/);
  assert(states.slice(0, 2).every(s => s.status === 'ready'));
  loader.setDemand(t => t.resourceId !== 'mesh:a');loader.retry();await flush();
  assert.equal(states[2].status, 'ready');assert.equal(states[0].status, 'deferred');
  loader.dispose();assert.equal(closes, 3);
});
void test('cancelled decoder keeps its reservation until it returns, then failed demand can retry', async () => {
  let states: ResourceLoadState[] = [], complete: (() => void) | undefined, decodes = 0, closes = 0;
  const a = { ...target, resourceId: 'mesh:a' }, b = { ...target, resourceId: 'mesh:b' };
  const loader = new ModelResourceLoader({ load: async request => budgetReply(request, 0, 160), cancel() {} }, v => { states = v; }, async () => {
    decodes++;if(decodes === 1)await new Promise<void>(resolve => { complete = resolve; });
    return { bindings: new Map(), close() { closes++; } };
  }, 2);
  loader.setDemand(t => t.resourceId === a.resourceId);loader.setTargets([a]);await flush();assert(complete);
  loader.setDemand(t => t.resourceId === b.resourceId);loader.setTargets([a, b]);await flush();
  assert.equal(states[1].status, 'error');assert.match(states[1].message!, /decoded 256 MiB/);assert.equal(decodes, 1);
  complete();await flush();assert.equal(closes, 1);assert.equal(states[0].status, 'deferred');
  loader.retry();await flush();assert.equal(states[1].status, 'ready');assert.equal(decodes, 2);
  loader.dispose();assert.equal(closes, 2);
});
void test('pending decoder is cancelled on view change; late bitmaps are closed and never installed', async () => {
  let states: ResourceLoadState[] = [], complete: (() => void) | undefined, closes = 0;
  const loader = new ModelResourceLoader({ load: async request => reply(request), cancel() {} }, v => { states = v; }, async () => {
    await new Promise<void>(resolve => { complete = resolve; });return { bindings: new Map(), close() { closes++; } };
  }, 2);
  loader.setDemand(() => true);loader.setTargets([target]);await flush();assert(complete);
  loader.setDemand(() => false);assert.equal(states[0].status, 'deferred');complete();await flush();
  assert.equal(closes, 1);assert.equal(states[0].status, 'deferred');assert(!states[0].data);
  loader.dispose();assert.equal(closes, 1);
});
void test('content version changes discard bounds, and unsupported resources remain explicit errors', async () => {
  let states: ResourceLoadState[] = [], calls = 0;
  const loader = new ModelResourceLoader({ load: async request => { calls++;if(request.expectedArtifactHash !== target.expectedArtifactHash)throw Error('unsupported material');return reply(request); }, cancel() {} }, v => { states = v; });
  loader.setDemand(() => false);loader.setTargets([target]);await flush();assert.equal(states[0].status, 'deferred');
  loader.setTargets([{ ...target, expectedArtifactHash: 'b'.repeat(64) }]);await flush();assert.equal(calls, 2);assert.equal(states[0].status, 'error');
  loader.setDemand(() => false);assert.equal(states[0].status, 'error');assert.match(states[0].message!, /unsupported/);loader.dispose();
});
