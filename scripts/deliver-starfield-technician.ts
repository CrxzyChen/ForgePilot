/// <reference types="node" />
/** Explicit, reviewable authoring delivery. Preparation never changes the game project. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { AnimationImportService } from '../studio/animation/animation-import-service.ts';
import { parseAnimationSource } from '../studio/resource-validation/animation-source.ts';
import { nativeBuiltinComponents } from '../studio/compiler/native-project-contract.ts';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { readGlbContainer } from '../studio/model/model-glb-container.ts';

type Operation = { command: string; input: Record<string, unknown> };
type Guard = { path: string; sha256: string | null };
type ProjectFile = { id: string; name: string; engine: { version: string }; entry: { scene: string }; [key: string]: unknown };
type RuntimeFile = { version: string; modules: unknown[]; systems: unknown[]; builtin_components: string[];
  input_actions: Record<string, string>; [key: string]: unknown };
type InputsFile = { schemaVersion: string; actions: { id: string; bindings: string[] }[] };
type MeshAsset = { id: string; kind: string; status: string; path: string; sha256: string; source: { sourceHash: string } };
type Plan = {
  version: 'starfield-technician-delivery/1'; status: 'PREPARED_NOT_APPLIED'; root: string;
  projectId: string; namespace: string; source: { path: string; sha256: string };
  tools: { player: string; playerHash: string; kernel: string; kernelHash: string };
  summary: string; before: Guard[]; operations: Operation[];
  review: Record<string, unknown>;
};
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const readJson = <T = Record<string, unknown>>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const projectRoot = realpathSync(resolve('work/projects/starfield-farm'));
const ns = 'game-60fcaf4fe9';
const sid = (value: string) => `${ns}:${value}`;
const id = {
  actor: sid('character/technician'), camera: sid('character/camera'), scene: sid('scene/technician-preview'),
  animation: sid('animation/technician-mpfb-v1'), instance: sid('animation-instance/technician-mpfb-v1'),
  model: sid('model/technician-mpfb-v1'), resource: sid('mesh/technician-mpfb-v1'),
  import: sid('import/technician-mpfb-v1'), clock: sid('component/animation-clock'),
  transform: sid('component/core-transform3d'), module: sid('module/technician-preview'), system: sid('system/technician-preview'),
};
const paths = {
  scene: 'scenes/technician-preview.game.json', script: 'scripts/technician-preview.ts',
  clocks: 'animations/technician-clocks.json', skins: 'animations/technician-skins.json',
  catalog: 'assets/technician-resources.json', budget: 'settings/resource-budget.json',
};
const controls = [
  { name: 'next-clip', key: 'Space', label: '循环四段动作' },
  { name: 'idle', key: 'KeyI', label: '待机与自然面部动作' },
  { name: 'blink', key: 'KeyB', label: '眨眼' },
  { name: 'gaze', key: 'KeyG', label: '转眼' },
  { name: 'expression', key: 'KeyE', label: '温和表情' },
  { name: 'full-view', key: 'Digit1', label: '正面全身' },
  { name: 'face-view', key: 'Digit2', label: '面部近景' },
  { name: 'side-view', key: 'Digit3', label: '侧面全身' },
].map(row => ({ ...row, action: sid(`input/technician-${row.name}`) }));
function contained(root: string, path: string) {
  const rel = relative(root, resolve(path));
  assert(rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..\\`) && !rel.startsWith('../'), 'Path must stay in its declared workspace.');
  return rel.replaceAll('\\', '/');
}
function gameplay(clipIds: string[]) {
  return `import { defineSystem, type SemanticId } from '@aigame/sdk';
type State = { clip: number; view: number; held: Record<string, boolean> };
const clips = ${JSON.stringify(clipIds)} as SemanticId[];
const actions = ${JSON.stringify(controls.map(row => row.action))} as SemanticId[];
const views = [
 { position: { x: 0, y: 1.0, z: 3.3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
 { position: { x: 0, y: 1.58, z: 0.62 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
 { position: { x: 2.7, y: 1.0, z: 0 }, rotation: { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 } }
];
export const review = defineSystem({ onFixedUpdate(ctx) {
 const old = (ctx.getState() ?? { clip: 0, view: 0, held: {} }) as State;
 const held: Record<string, boolean> = {};
 const pressed = actions.map(action => { held[action] = Number(ctx.readInput(action) ?? 0) > 0; return held[action] && !old.held[action]; });
 let clip = old.clip, view = old.view;
 if (pressed[0]) clip = (clip + 1) % clips.length;
 for (let index = 1; index <= 4; index++) if (pressed[index]) clip = index - 1;
 for (let index = 5; index <= 7; index++) if (pressed[index]) view = index - 5;
 if (clip !== old.clip) {
  if (!ctx.controlAnimation) throw new Error('TECHNICIAN_ANIMATION_SELECTION_UNAVAILABLE');
  ctx.controlAnimation({ instance: '${id.instance}', control: { op: 'play', clip: clips[clip], looping: true } });
 }
 if (view !== old.view) {
  ctx.writeField('${id.camera}', '${id.transform}', '/position', views[view].position);
  ctx.writeField('${id.camera}', '${id.transform}', '/rotation', views[view].rotation);
 }
 ctx.setState({ clip, view, held });
} });\n`;
}

async function prepare(output: string) {
  assert(!existsSync(output), 'Preserve earlier plans; choose a fresh output filename.');
  const before = new Map<string, string | null>();
  const guard = (path: string) => {
    const bytes = existsSync(join(projectRoot, path)) ? readFileSync(join(projectRoot, path)) : null;
    before.set(path, bytes ? hash(bytes) : null); return bytes;
  };
  const project = JSON.parse(guard('project.aigame.json')!.toString('utf8')) as ProjectFile;
  assert.equal(project.id, `local:${ns}`);
  const runtime = JSON.parse(guard('scripts/runtime.json')!.toString('utf8')) as RuntimeFile;
  assert.equal(runtime.version, 'game-project/7', 'This reviewed migration is specifically /7 -> /9.');
  assert.deepEqual(runtime.modules, []); assert.deepEqual(runtime.systems, []);
  assert(!runtime.resource_catalog && !runtime.animation && !runtime.rendering, 'Do not silently replace other game selections.');
  const settings = JSON.parse(guard('settings/project.json')!.toString('utf8'));
  const inputs = JSON.parse(guard('input/actions.json')!.toString('utf8')) as InputsFile;
  guard('scripts/game-sdk.d.ts'); guard('scenes/main.game.json'); guard('capabilities/components.json');
  for (const path of Object.values(paths)) assert.equal(guard(path), null, `First delivery must not overwrite ${path}`);
  const delivery = readJson<{ candidatePath: string; candidateSha256: string }>(resolve('artifacts/studio-external-art-20261110/delivery.json'));
  const sourcePath = contained(projectRoot, String(delivery.candidatePath));
  assert.equal(hash(guard(sourcePath)!), delivery.candidateSha256);
  const player = resolve('target/debug/ai-game-player.exe'), kernel = resolve('target/debug/kernelctl.exe');
  const args = { sourcePath, expectedSourceHash: delivery.candidateSha256, importId: id.import, animationId: id.animation,
    modelId: id.model, resourceId: id.resource, name: '星田远航技师 · MPFB 完整人物', ticksPerSecond: 60,
    missingNormals: 'reject', materialMode: 'standard-pbr' };
  console.log('Preparing complete character import without changing project files.');
  const mutation = new AnimationImportService(projectRoot, player, (path, bytes) => before.set(path, bytes ? hash(bytes) : null)).inspect(args);
  const prepared = mutation.data;
  const after = (path: string) => {
    const file = mutation.after.find(row => row.path === path);
    assert(file && typeof file.content === 'string');
    return Buffer.from(file.content, 'base64');
  };
  const animationBytes = after(prepared.animationPath), source = parseAnimationSource(animationBytes.toString('utf8'));
  const assets = JSON.parse(after('assets/asset-manifest.json').toString('utf8')) as { assets: MeshAsset[] };
  const asset = assets.assets.find(row => row.id === id.resource);
  assert(asset && asset.kind === 'mesh' && asset.status === 'ready');
  const clipNames = ['idle_with_face', 'eye_blink_test', 'eye_gaze_test', 'gentle_expression_test'];
  const gltf = readGlbContainer(readFileSync(join(projectRoot, sourcePath))).document;
  assert(Array.isArray(gltf.animations) && gltf.animations.length === source.clips.length);
  const sourceClipNames = (gltf.animations as { name?: string }[]).map(clip => clip.name);
  const clipIds = clipNames.map(name => {
    const clips = source.clips.filter((_clip, index) => sourceClipNames[index] === name);
    assert.equal(clips.length, 1, `Expected one named clip ${name}`); return clips[0]!.id;
  });
  const builtin = [...new Set([...runtime.builtin_components, 'render:directional-light'])] as string[];
  const descriptors = nativeBuiltinComponents(builtin, 'game-project/9');
  const component = (type: string, data: Record<string, unknown> = {}) => {
    const descriptor = descriptors.find(row => row.type === type); assert(descriptor);
    return { id: sid(`component/${type.replace(':', '-')}`), type, enabled: true,
      data: { ...Object.fromEntries(descriptor.fields.map(field => [field.name, structuredClone(field.default)])), ...data } };
  };
  const objects: Record<string, unknown>[] = [];
  const object = (objectId: string, name: string, components: unknown[], parentId: string | null = null) => {
    objects.push({ id: objectId, name, parentId, enabled: true, visible: true, locked: false, order: objects.length, components });
  };
  const clockKey = { object: id.actor, component: id.clock };
  object(id.actor, '完整技师', [component('core:transform3d'), { id: id.clock, type: 'animation:clock', enabled: true,
    data: { schemaVersion: '1.0.0', instanceId: id.instance, animationId: id.animation, clipId: clipIds[0],
      simulationTicksPerSecond: 60, anchorTick: 0, positionTick: 0, speedNumerator: 1, speedDenominator: 1, playing: true, loop: true } }]);
  const skins = source.skins.map((skin, index) => {
    const objectId = sid(`character/technician-part-${index}`);
    object(objectId, `技师部件 ${index + 1}`, [component('core:transform3d'), component('render:mesh3d', { mesh: id.resource })], id.actor);
    return { object: objectId, component: sid('component/skin'), instance: id.instance,
      sourcePath: prepared.animationPath, sourceHash: hash(animationBytes), skinId: skin.id };
  });
  assert.equal(skins.length, 9, 'This delivery must retain all nine source parts.');
  object(id.camera, '人物审阅相机', [component('core:transform3d', { position: { x: 0, y: 1.0, z: 3.3 } }),
    component('render:camera3d', { fieldOfView: 42, near: 0.01, far: 100, primary: true, clearColor: '#101820' })]);
  object(sid('character/key-light'), '柔和主光', [component('core:transform3d'), component('render:directional-light', {
    direction: { x: -0.5, y: -1, z: -1 }, intensity: 1.2, ambientIntensity: 0.3, shadowEnabled: true,
  })]);
  const fileOp = (path: string, value: unknown): Operation => {
    if (!before.has(path)) guard(path);
    const content = typeof value === 'string' ? value : json(value);
    const baseHash = before.get(path);
    return baseHash === null ? { command: 'project.file.create', input: { path, content } }
      : { command: 'project.file.write', input: { path, content, baseHash } };
  };
  const newInputs = controls.map(row => ({ id: row.action, bindings: [row.key] }));
  assert(!inputs.actions.some(row => newInputs.some(input => input.id === row.id)));
  const nextRuntime = { ...runtime, version: 'game-project/9', scene: paths.scene,
    builtin_components: builtin, resource_catalog: paths.catalog, rendering: { version: 'native-scene-render/1' },
    animation: { version: 'native-scene-animation/2', source: paths.clocks, skins: paths.skins },
    modules: [{ id: id.module, source: paths.script }], systems: [{ id: id.system, module: id.module, export: 'review',
      writable: [clockKey, { object: id.camera, component: id.transform }], object_namespace: ns }],
    input_actions: { ...runtime.input_actions, ...Object.fromEntries(newInputs.map(input => [input.id, 'number'])) },
  };
  const operations: Operation[] = [
    ...prepared.operations,
    fileOp(paths.budget, { version: 'project-resource-budget/1', projectScale: 'medium', targetDevice: 'discrete' }),
    fileOp(paths.catalog, { version: 'native-resource-catalog/3', resources: [{ id: asset.id, kind: 'mesh', projectPath: asset.path, sourceHash: asset.source.sourceHash, derivedHash: asset.sha256 }] }),
    fileOp(paths.clocks, { version: 'native-animation-clocks/1', catalog: [{ id: source.animationId, ticks_per_second: source.ticksPerSecond,
      clips: source.clips.map(clip => ({ id: clip.id, duration_ticks: clip.durationTicks })) }], bindings: [{ id: id.instance, key: clockKey, animation: source.animationId }] }),
    fileOp(paths.skins, { version: 'native-animation-skins/1', bindings: skins }),
    fileOp(paths.scene, { schemaVersion: '2.0.0-alpha.1', id: id.scene, name: '星田远航 · 完整技师审阅', space: '3d', objects }),
    fileOp(paths.script, gameplay(clipIds)), fileOp('input/actions.json', { ...inputs, actions: [...inputs.actions, ...newInputs] }),
    fileOp('scripts/runtime.json', nextRuntime), fileOp('settings/project.json', { ...settings, startupScene: paths.scene }),
    fileOp('project.aigame.json', { ...project, entry: { ...project.entry, scene: paths.scene } }),
  ];
  const plan: Plan = { version: 'starfield-technician-delivery/1', status: 'PREPARED_NOT_APPLIED', root: projectRoot,
    projectId: project.id, namespace: ns, source: { path: sourcePath, sha256: delivery.candidateSha256 },
    tools: { player, playerHash: hash(readFileSync(player)), kernel, kernelHash: hash(readFileSync(kernel)) },
    summary: '导入完整 MPFB 技师并接入可切换动作与观察角度的普通游戏场景',
    before: [...before].map(([path, sha256]) => ({ path, sha256 })), operations,
    review: { migration: 'game-project/7 -> game-project/9 + rendering/1 + animation/2',
      runtimeDependency: 'Existing native engine only; no Blender or MPFB runtime dependency.',
      sourceParts: skins.length, bones: source.skeletons.reduce((sum, skeleton) => sum + skeleton.bones.length, 0),
      clips: clipNames.map((name, index) => ({ name, id: clipIds[index] })), controls,
      modelPath: prepared.modelPath, animationPath: prepared.animationPath, descriptorPath: prepared.descriptorPath,
      preserves: ['Project ID, namespace, installed SDK and templates', 'Original scenes/main.game.json', 'All existing resources and other candidates'],
      rollback: 'One Studio ChangeSet restores the exact authoring state; no claim of solver or external-I/O rollback.',
      applyPreconditions: ['Parent confirms current Studio/client has exited', 'Review exact plan SHA-256', 'Ordinary Player and Studio acceptance completed'],
    } };
  for (const entry of plan.before) assert.equal(existsSync(join(projectRoot, entry.path)) ? hash(readFileSync(join(projectRoot, entry.path))) : null, entry.sha256, `Source changed while preparing ${entry.path}`);
  mkdirSync(dirname(output), { recursive: true }); const text = json(plan); writeFileSync(output, text);
  console.log(JSON.stringify({ status: plan.status, plan: output, sha256: hash(text), operations: operations.length, controls }));
}

async function apply(planPath: string) {
  assert(process.argv.includes('--client-exited'), 'Apply requires explicit parent confirmation that the active client exited.');
  const option = (name: string) => process.argv[process.argv.indexOf(name) + 1];
  assert(process.argv.includes('--reviewed-plan-sha256'), 'Exact reviewed plan hash is required.');
  assert(process.argv.includes('--validated-ordinary-paths'), 'Parent must first confirm ordinary Player/Studio validation.');
  const text = readFileSync(planPath, 'utf8'); assert.equal(hash(text), option('--reviewed-plan-sha256'));
  const plan = JSON.parse(text) as Plan;
  assert.equal(plan.version, 'starfield-technician-delivery/1'); assert.equal(plan.status, 'PREPARED_NOT_APPLIED');
  assert.equal(realpathSync(plan.root), projectRoot); assert.equal(plan.projectId, `local:${ns}`); assert.equal(plan.namespace, ns);
  for (const entry of plan.before) {
    contained(projectRoot, join(projectRoot, entry.path));
    assert.equal(existsSync(join(projectRoot, entry.path)) ? hash(readFileSync(join(projectRoot, entry.path))) : null, entry.sha256, `Stale delivery plan: ${entry.path}`);
  }
  assert.equal(hash(readFileSync(plan.tools.player)), plan.tools.playerHash, 'Player changed; prepare a new plan.');
  assert.equal(hash(readFileSync(plan.tools.kernel)), plan.tools.kernelHash, 'Kernel changed; prepare a new plan.');
  const registry = new StudioCommandRegistry({ projectRoot, kernelCliPath: plan.tools.kernel, playerExecutablePath: plan.tools.player });
  const changes = new StudioChangeSetService({ projectRoot, kernelCliPath: plan.tools.kernel, registry, defaultReviewProtocol: 'changeset-review/2' });
  const resultPath = `${planPath}.result.json`; assert(!existsSync(resultPath), 'Do not repeat an already recorded delivery.');
  let appliedId: string | undefined;
  try {
    const proposal = await changes.propose({ summary: plan.summary, operations: plan.operations });
    assert.equal(proposal.status, 'awaitingApproval');
    // Explicit execution of the already authorized user task and exact reviewed plan.
    // This is not a fixture approval and does not select or import any other candidate.
    const approved = await changes.approveAsync(proposal.id); assert.equal(approved.status, 'approved');
    const applied = changes.apply(proposal.id); assert.equal(applied.status, 'applied'); appliedId = applied.id;
    const definition = prepareNativeProjectDefinition(projectRoot);
    assert.equal(definition.command.animation?.skins?.length, 9);
    const project = readJson<ProjectFile>(join(projectRoot, 'project.aigame.json'));
    const { payload } = prepareNativePlayerPackage(projectRoot, { id: project.id, name: project.name, version: '1' }, paths.scene, project.engine.version);
    assert.equal(payload.schemaVersion, '3.1.0'); assert.equal(payload.runtime.resourceBudget.targetDevice, 'discrete');
    const record = { status: 'APPLIED_AND_COMPILED', changeSetId: appliedId, proposalHash: applied.proposalHash,
      reviewedPlanHash: hash(text), root: projectRoot, scene: paths.scene, controls,
      authorization: 'User requested complete character import and native runtime; parent confirmed exact plan, ordinary-path validation and client exit.',
      runtimeAcceptance: 'Separate ordinary Player/Studio measurements; compilation is not a new visual acceptance.' };
    writeFileSync(resultPath, json(record)); console.log(json(record));
  } catch (error) {
    const rollback = appliedId ? changes.rollback(appliedId) : undefined;
    writeFileSync(resultPath, json({ status: 'FAILED', changeSetId: appliedId, rollbackStatus: rollback?.status,
      message: error instanceof Error ? error.message : String(error) })); throw error;
  } finally { registry.dispose(); }
}

const mode = process.argv[2], output = resolve(process.argv[3] ?? 'artifacts/project-budget-character-20261110/starfield-technician-plan.json');
contained(resolve('artifacts'), output);
assert(mode === '--prepare' || mode === '--apply', 'Usage: --prepare <fresh-plan.json> | --apply <plan.json> --client-exited --validated-ordinary-paths --reviewed-plan-sha256 <sha256>');
if (mode === '--prepare') await prepare(output); else await apply(output);
