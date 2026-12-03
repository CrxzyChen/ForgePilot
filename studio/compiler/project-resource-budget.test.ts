import assert from 'node:assert/strict';
import test from 'node:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';
import { RESOURCE_BUDGET_PATH, resourceBudgetDefaults } from '../contracts/resource-budget.ts';
import { resolveProjectResourceBudget } from '../resource-validation/resource-budget.ts';
import { compileNativePlayerPackage, compileNativeSceneSource } from './native-player-package.ts';
import { prepareNativeProjectSourceDefinition, prepareNativeSessionDefinition } from './native-project-loader.ts';
import { readProjectResourceBudget } from './project-resource-budget.ts';
import { compileNativeAnimationSkins } from './native-animation-skins.ts';
import type { NativeAnimationSource, NativeOpenCommand } from '../contracts/compiled-project.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';

const MiB = 1024 * 1024;
const authored = (scale = 'medium', target = 'discrete', limits?: Record<string, unknown>) => ({
  version: 'project-resource-budget/1', projectScale: scale, targetDevice: target,
  ...(limits === undefined ? {} : { limits }),
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'project-budget-'));
  cpSync(resolve('fixtures/r10/native-project'), root, { recursive: true });
  mkdirSync(join(root, 'settings'));
  mkdirSync(join(root, 'input'));
  writeFileSync(join(root, 'settings/project.json'), JSON.stringify({ tickRate: 60 }));
  writeFileSync(join(root, 'input/actions.json'), JSON.stringify({ actions: [{ id: 'input:move', bindings: ['KeyW'] }] }));
  return root;
}
function put(root: string, value: unknown) {
  writeFileSync(join(root, RESOURCE_BUDGET_PATH), JSON.stringify(value));
}

void test('project size and device resolve distinct capacities without changing source safety', () => {
  for (const scale of ['small', 'medium', 'large'] as const) for (const target of ['integrated', 'discrete'] as const) {
    assert.deepEqual(resolveProjectResourceBudget(authored(scale, target)), resourceBudgetDefaults(scale, target));
  }
  assert.equal(resourceBudgetDefaults().limits.gpuResidentBytes, 768 * MiB);
  assert.equal(resolveProjectResourceBudget(authored('large', 'discrete')).limits.gpuResidentBytes, 3072 * MiB);
  assert.equal(ANIMATION_RESOURCE_SAFETY.sourceBytes, 64 * MiB);
  assert.equal(ANIMATION_RESOURCE_SAFETY.metadataBytes, 4 * MiB);
});
void test('explicit residency overrides reject versions, unknown fields, null and unsafe capacities', () => {
  const override = resolveProjectResourceBudget(authored('small', 'discrete', { animationSourceResidentBytes: 111, gpuResidentBytes: 2048 * MiB }));
  assert.equal(override.limits.animationSourceResidentBytes, 111);
  assert.equal(override.limits.gpuResidentBytes, 2048 * MiB);
  for (const value of [null, {}, { ...authored(), version: 'project-resource-budget/2' }, { ...authored(), safety: { sourceBytes: 1 } },
    authored('unknown'), authored('small', 'phone'), { ...authored(), limits: null },
    authored('small', 'integrated', { sourceBytes: 1 }),
    ...[0, -1, 0.5, 4 * 1024 * MiB + 1, Number.MAX_SAFE_INTEGER].map(v => authored('small', 'integrated', { animationSourceResidentBytes: v })),
    authored('small', 'integrated', { gpuResidentBytes: 16 * 1024 * MiB + 1 }),
  ]) assert.throws(() => resolveProjectResourceBudget(value), { code: 'PROJECT_RESOURCE_BUDGET_INVALID' });
});
void test('budget metadata reads are bounded independently of resource and quality sizes', () => {
  const root = fixture();
  assert.deepEqual(readProjectResourceBudget(root, () => assert.fail('absent file read')), { present: false, policy: resourceBudgetDefaults() });
  put(root, authored());
  let observed = 0;
  const result = readProjectResourceBudget(root, (path, limit) => {
    assert.equal(path, RESOURCE_BUDGET_PATH); observed = limit;
    return readFileSync(join(root, path), 'utf8');
  });
  assert.equal(result.present, true); assert.equal(observed, 65536);
  put(root, { ...authored(), limits: null });
  assert.throws(() => readProjectResourceBudget(root, path => readFileSync(join(root, path), 'utf8')), { code: 'PROJECT_RESOURCE_BUDGET_INVALID' });
});
void test('ordinary session cache invalidates added, edited, malformed and removed policy files', () => {
  const root = fixture();
  const initial = prepareNativeSessionDefinition(root);
  assert.equal(prepareNativeSessionDefinition(root), initial);
  put(root, authored());
  const configured = prepareNativeSessionDefinition(root);
  assert.notEqual(configured, initial);
  assert.notEqual(configured.command.project_revision, initial.command.project_revision);
  assert.equal(configured.resourceBudget!.limits.gpuResidentBytes, 1536 * MiB);
  assert.equal(prepareNativeSessionDefinition(root), configured);
  put(root, authored('large', 'discrete', { gpuResidentBytes: 1900 * MiB }));
  const changed = prepareNativeSessionDefinition(root);
  assert.notEqual(changed.command.project_revision, configured.command.project_revision);
  assert.equal(changed.resourceBudget!.limits.gpuResidentBytes, 1900 * MiB);
  put(root, { ...authored(), version: 'unrecognized' });
  assert.throws(() => prepareNativeSessionDefinition(root), { code: 'PROJECT_RESOURCE_BUDGET_INVALID' });
  unlinkSync(join(root, RESOURCE_BUDGET_PATH));
  const restored = prepareNativeSessionDefinition(root);
  assert.deepEqual(restored.resourceBudget, initial.resourceBudget);
  assert.equal(restored.command.project_revision, initial.command.project_revision);
});
void test('retained source admission detects policy creation, mutation and deletion', () => {
  const root = fixture();
  const absent = prepareNativeProjectSourceDefinition(root, 'scripts/runtime.json');
  put(root, authored());
  assert.throws(() => absent.assertCurrent(), { code: 'NATIVE_PROJECT_CHANGED' });
  const prepared = prepareNativeProjectSourceDefinition(root, 'scripts/runtime.json');
  assert(prepared.dependencies.some(d => d.path === RESOURCE_BUDGET_PATH));
  put(root, authored('large'));
  assert.throws(() => prepared.assertCurrent(), { code: 'NATIVE_PROJECT_CHANGED' });
  const current = prepareNativeProjectSourceDefinition(root, 'scripts/runtime.json');
  unlinkSync(join(root, RESOURCE_BUDGET_PATH));
  assert.throws(() => current.assertCurrent(), { code: 'NATIVE_PROJECT_CHANGED' });
});
void test('ordinary Player and source compiler deliver identical resolved project policy', () => {
  const root = fixture();
  put(root, authored('large', 'discrete', { animationDecodedResidentBytes: 350 * MiB }));
  const expected = resolveProjectResourceBudget(authored('large', 'discrete', { animationDecodedResidentBytes: 350 * MiB }));
  const player = compileNativePlayerPackage(root, { id: 'project:budget', name: 'Budget', version: '1' }, 'scenes/main.game.json', 'test', () => {});
  const scene = compileNativeSceneSource(root, 'scripts/runtime.json', undefined, () => {});
  assert.deepEqual(player.payload.runtime.resourceBudget, expected);
  assert.equal(player.payload.schemaVersion, '3.1.0', 'Old Player must reject rather than ignore the new capacity contract');
  assert.deepEqual(scene.runtime.resourceBudget, expected);
  assert.equal(player.payload.runtime.memoryBytes, 256 * MiB, 'VM memory is a distinct safety domain');
  assert.equal('resourceBudget' in player.payload.runtime.native.program, false, 'No device policy in authoritative game VM command');
});
void test('package publication rejects a policy edit after admission and mixed policies across scenes', () => {
  const project = { id: 'project:budget', name: 'Budget', version: '1' };
  const root = fixture(); put(root, authored());
  assert.throws(() => compileNativePlayerPackage(root, project, 'scenes/main.game.json', 'test', () => put(root, authored('large'))), { code: 'NATIVE_PROJECT_CHANGED' });
  const multiple = fixture(); put(multiple, authored());
  const nextManifest = JSON.parse(readFileSync(join(multiple, 'scripts/runtime.json'), 'utf8')) as Record<string, unknown>;
  const nextScene = JSON.parse(readFileSync(join(multiple, 'scenes/main.game.json'), 'utf8')) as Record<string, unknown>;
  nextScene.id = 'scene:second'; nextManifest.scene = 'scenes/second.game.json';
  writeFileSync(join(multiple, 'scenes/second.game.json'), JSON.stringify(nextScene));
  writeFileSync(join(multiple, 'scripts/second.json'), JSON.stringify(nextManifest));
  writeFileSync(join(multiple, 'scripts/scenes.json'), JSON.stringify({ version: 'native-scene-catalog/1', scenes: { 'scene:second': { manifest: 'scripts/second.json' } } }));
  assert.throws(() => compileNativePlayerPackage(multiple, project, 'scenes/main.game.json', 'test', () => put(multiple, authored('large'))), { code: 'NATIVE_PROJECT_CHANGED' });
  const unchanged = compileNativePlayerPackage(multiple, project, 'scenes/main.game.json', 'test', () => {});
  assert.equal(unchanged.scenes.length, 2);
  const cancelled = new Error('PRESENTATION_PREPARATION_CANCELLED');
  assert.throws(() => compileNativePlayerPackage(multiple, project, 'scenes/main.game.json', 'test', () => { throw cancelled; }), (error: unknown) => error === cancelled);
});
void test('explicit project capacity admits a source above legacy 4 MiB while safety, hash and capacity remain enforced', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const source = {
    schemaVersion: '1.2.0', animationId: 'animation:capacity', ticksPerSecond: 60, nodes: [],
    skeletons: [{ id: 'skeleton:body', bones: [{ id: 'bone:root', parentId: null, pose: { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] } }] }],
    skins: [{ id: 'skin:body', skeletonId: 'skeleton:body', meshResourceId: 'mesh:body', meshPartId: 'part:body', bindingMode: 'rest-pose',
      bindMatrix: identity, bindings: [{ boneId: 'bone:root', inverseBindMatrix: identity }], vertices: [{ vertexId: 'vertex:one', influences: [{ boneId: 'bone:root', weight: 1 }] }] }],
    clips: [{ id: 'clip:idle', durationTicks: 60, tracks: [] }],
  };
  const text = JSON.stringify(source) + ' '.repeat(4 * MiB);
  const sourceHash = createHash('sha256').update(text).digest('hex');
  const document = { version: 'native-animation-skins/1', bindings: [{ object: 'object:mesh', component: 'component:skin', instance: 'animation-instance:body', sourcePath: 'animations/body.animation.json', sourceHash, skinId: 'skin:body' }] };
  const clocks: NativeAnimationSource = { version: 'native-animation-clocks/1', catalog: [{ id: 'animation:capacity', ticks_per_second: 60, clips: [{ id: 'clip:idle', duration_ticks: 60 }] }], bindings: [{ id: 'animation-instance:body', key: { object: 'object:body', component: 'component:clock' }, animation: 'animation:capacity' }] };
  const components: NativeOpenCommand['components'] = [[{ object: 'object:mesh', component: 'component:mesh' }, { component_type: 'render:mesh3d', value: { mesh: 'mesh:body' } }]];
  const resources: RuntimeAssetReference[] = [{ id: 'mesh:body', kind: 'mesh', projectPath: 'models/body.glb', sourceHash: 'a'.repeat(64) }];
  const compact = JSON.stringify(source);
  const compactHash = createHash('sha256').update(compact).digest('hex');
  const compileCatalog = (count: number, capacity?: number) => {
    const bindings = Array.from({ length: count }, (_, i) => ({
      ...document.bindings[0]!, object: 'object:mesh-' + i,
      sourcePath: 'animations/body-' + i + '.animation.json', sourceHash: compactHash,
    }));
    const instances: NativeOpenCommand['components'] = bindings.map(({ object }) => [
      { ...components[0]![0], object }, components[0]![1],
    ]);
    const selected = capacity === undefined ? undefined : resolveProjectResourceBudget({
      ...authored('small', 'integrated', { animationSourceEntries: capacity }), version: 'project-resource-budget/2',
    });
    return compileNativeAnimationSkins({ version: document.version, bindings }, clocks, instances, resources, () => compact, selected);
  };
  assert.equal(compileCatalog(16).work.sourceReads, 16);
  assert.throws(() => compileCatalog(17), /source count budget/);
  assert.equal(compileCatalog(17,17).work.sourceReads, 17);
  assert.throws(() => compileCatalog(18,17), /source count budget/);
  assert.throws(() => compileCatalog(1,33), {code:'PROJECT_RESOURCE_BUDGET_INVALID'});
  assert.throws(() => resolveProjectResourceBudget(authored('small','integrated',{animationSourceEntries:17})), {code:'PROJECT_RESOURCE_BUDGET_INVALID'});
  assert.throws(() => compileNativeAnimationSkins(document, clocks, components, resources, () => text), { code: 'NATIVE_ANIMATION_SKIN_INVALID' });
  let readLimit = 0;
  const result = compileNativeAnimationSkins(document, clocks, components, resources, (_path, limit) => { readLimit = limit; return text; }, resourceBudgetDefaults());
  assert.equal(readLimit, ANIMATION_RESOURCE_SAFETY.sourceBytes);
  assert.equal(result.work.sourceReads, 1);
  assert.equal(result.work.sourceBytes, Buffer.byteLength(text));
  assert.equal(result.components[0]![1].value.sourceHash, sourceHash);
  const low = resolveProjectResourceBudget(authored('small', 'integrated', { animationSourceResidentBytes: text.length - 1 }));
  assert.throws(() => compileNativeAnimationSkins(document, clocks, components, resources, () => text, low), { code: 'PROJECT_RESOURCE_BUDGET_EXCEEDED' });
  const changed = structuredClone(document); changed.bindings[0]!.sourceHash = 'b'.repeat(64);
  assert.throws(() => compileNativeAnimationSkins(changed, clocks, components, resources, () => text, resourceBudgetDefaults()), { code: 'NATIVE_ANIMATION_SKIN_INVALID' });
  assert.equal(components.length, 1, 'Failed preparation never mutates admitted scene components');
  const largeText = JSON.stringify(source) + ' '.repeat(33 * MiB);
  const largeHash = createHash('sha256').update(largeText).digest('hex');
  const multiple = structuredClone(document);
  multiple.bindings[0]!.sourceHash = largeHash;
  multiple.bindings.push({ ...multiple.bindings[0]!, object: 'object:second', sourcePath: 'animations/second.animation.json' });
  const multipleComponents: NativeOpenCommand['components'] = [...components,
    [{ object: 'object:second', component: 'component:mesh' }, structuredClone(components[0]![1])]];
  const larger = compileNativeAnimationSkins(multiple, clocks, multipleComponents, resources, () => largeText, resourceBudgetDefaults('medium', 'discrete'));
  assert.equal(larger.work.sourceReads, 2);
  assert.equal(larger.work.sourceBytes, Buffer.byteLength(largeText) * 2);
  assert(larger.work.sourceBytes > 64 * MiB, 'Configured capacities must not retain the legacy aggregate cap');
  assert.throws(() => compileNativeAnimationSkins(multiple, clocks, multipleComponents, resources, () => largeText, resourceBudgetDefaults()), { code: 'PROJECT_RESOURCE_BUDGET_EXCEEDED' });
});

void test('expanded presentation and source catalog budgets are explicit and bounded', () => {
  const limits = { animationSourceEntries: 20, presentationFrameBytes: 16 * MiB, catalogSourceBytes: 512 * MiB };
  const configuration = { ...authored('medium', 'integrated', limits), version: 'project-resource-budget/3' };
  const resolved = resolveProjectResourceBudget(configuration);
  assert.equal(resolved.version, 'resource-budget/3');
  assert.equal(resolved.limits.presentationFrameBytes, 16 * MiB);
  assert.equal(resolved.limits.catalogSourceBytes, 512 * MiB);
  for (const version of ['project-resource-budget/1', 'project-resource-budget/2'])
    assert.throws(() => resolveProjectResourceBudget({ ...configuration, version }));
  for (const [key,min,max] of [['presentationFrameBytes',8*MiB,32*MiB],['catalogSourceBytes',256*MiB,1024*MiB]] as const) {
    for (const n of [min, max]) assert.equal(resolveProjectResourceBudget({...configuration,limits:{...limits,[key]:n}}).limits[key],n);
    for (const n of [min-1,max+1,null]) assert.throws(() => resolveProjectResourceBudget({...configuration,limits:{...limits,[key]:n}}));
  }
});
