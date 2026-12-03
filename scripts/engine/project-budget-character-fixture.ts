import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AnimationImportService } from '../../studio/animation/animation-import-service.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { AnimationSource } from '../../studio/contracts/animation-source.ts';
import { readGlbContainer } from '../../studio/model/model-glb-container.ts';

const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Test fixture mutations use the ordinary authoring/ChangeSet ports. Never calls Blender. */
export async function prepareBudgetCharacterFixture(input: {
  root: string; output: string; player: string; importArgs: Record<string, unknown>;
  source: AnimationSource; originalClipNames: string[];
}) {
  const { root, output, player, importArgs, source } = input;
  const registry = new StudioCommandRegistry({ projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'), playerExecutablePath: player });
  const changes = new StudioChangeSetService({ projectRoot: root,
    kernelCliPath: resolve('target/debug/kernelctl.exe'), registry, defaultReviewProtocol: 'changeset-review/2' });
  const records: unknown[] = [];
  const fileOp = (path: string, value: unknown) => {
    const content = typeof value === 'string' ? value : json(value);
    return existsSync(join(root, path))
      ? { command: 'project.file.write', input: { path, content, baseHash: hash(readFileSync(join(root, path))) } }
      : { command: 'project.file.create', input: { path, content } };
  };
  async function transact(summary: string, operations: Array<{ command: string; input: Record<string, unknown> }>) {
    const started = performance.now();
    console.log(JSON.stringify({ stage: 'changeset-propose', summary }));
    const proposal = await changes.propose({ summary, operations });
    assert.equal(proposal.status, 'awaitingApproval');
    console.log(JSON.stringify({ stage: 'changeset-previewed', summary, elapsedMs: performance.now() - started }));
    // Explicit acceptance-fixture confirmation, never represented as a human approval in the source project.
    const approved = await changes.approveAsync(proposal.id);
    assert.equal(approved.status, 'approved');
    const applied = changes.apply(proposal.id);
    assert.equal(applied.status, 'applied');
    records.push({ id: applied.id, summary, proposalHash: applied.proposalHash, status: applied.status });
    console.log(JSON.stringify({ stage: 'changeset-applied', summary, id: applied.id, elapsedMs: performance.now() - started }));
    return applied.id;
  }
  try {
    await transact('Select project and target-device resource policy', [fileOp('settings/resource-budget.json', {
      version: 'project-resource-budget/1', projectScale: 'medium', targetDevice: 'discrete',
    })]);
    console.log(JSON.stringify({ stage: 'complete-character-inspection' }));
    const inspectionStarted = performance.now();
    const mutation = new AnimationImportService(root, player).inspect(importArgs);
    console.log(JSON.stringify({ stage: 'complete-character-inspected', elapsedMs: performance.now() - inspectionStarted, memory: process.memoryUsage() }));
    const prepared = mutation.data;
    const beforeManifest = readFileSync(join(root, 'assets/asset-manifest.json'));
    const importChangeSet = await transact('Import the complete MPFB model, materials and four animation clips', prepared.operations);
    const manifest = JSON.parse(readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'));
    const asset = manifest.assets.find((row: any) => row.id === prepared.resourceId);
    assert(asset && asset.status === 'ready');
    assert.equal(hash(readFileSync(join(root, asset.path))), asset.sha256);
    const originalGlb = readGlbContainer(readFileSync(join(root, String(importArgs.sourcePath))));
    const publishedGlb = readGlbContainer(readFileSync(join(root, asset.path)));
    const imageHashes = (glb: ReturnType<typeof readGlbContainer>) => {
      const document = glb.document as any;
      const binary = glb.binary; assert(binary);
      return document.images.map((image: any) => {
        const view = document.bufferViews[image.bufferView];
        return hash(binary.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength));
      }).sort();
    };
    assert.deepEqual(imageHashes(publishedGlb), imageHashes(originalGlb), 'Every original embedded texture must survive publication byte-for-byte.');
    const animationHash = hash(readFileSync(join(root, prepared.animationPath)));
    const importedModel = JSON.parse(readFileSync(join(root, prepared.modelPath), 'utf8'));
    assert.equal(importedModel.parts.length, source.skins.length);
    const clipsByName = Object.fromEntries(input.originalClipNames.map((name, i) => [name, source.clips[i]!.id]));
    assert(clipsByName.idle_with_face && clipsByName.eye_blink_test && clipsByName.eye_gaze_test);
    const builtin = ['core:transform3d', 'render:camera3d', 'render:mesh3d', 'render:material', 'render:directional-light'];
    const descriptors = nativeBuiltinComponents(builtin, 'game-project/9');
    const component = (type: string, data: Record<string, unknown> = {}) => ({
      id: `instance:${type.split(':')[1]}`, type, enabled: true,
      data: { ...Object.fromEntries(descriptors.find(row => row.type === type)!.fields.map(field => [field.name, structuredClone(field.default)])), ...data },
    });
    const objects: any[] = [];
    const object = (id: string, components: any[], parentId: string | null = null) => {
      const row = { id, name: id, parentId, enabled: true, visible: true, locked: false, order: objects.length, components };
      objects.push(row); return row;
    };
    const actor = 'game-60fcaf4fe9:character/technician';
    const instance = 'animation-instance:starfield-technician';
    const clockKey = { object: actor, component: 'instance:clock' };
    object(actor, [component('core:transform3d'), { id: clockKey.component, type: 'animation:clock', enabled: true,
      data: { schemaVersion: '1.0.0', instanceId: instance, animationId: source.animationId, clipId: clipsByName.idle_with_face,
        simulationTicksPerSecond: 60, anchorTick: 0, positionTick: 0, speedNumerator: 1, speedDenominator: 1, playing: true, loop: true } }]);
    const skins = source.skins.map((skin, part) => {
      const mesh = object(`game-60fcaf4fe9:character/part-${part}`,
        [component('core:transform3d'), component('render:mesh3d', { mesh: prepared.resourceId })], actor);
      return { object: mesh.id, component: 'instance:skin', instance,
        sourcePath: prepared.animationPath, sourceHash: animationHash, skinId: skin.id };
    });
    object('game-60fcaf4fe9:character/camera', [component('core:transform3d', { position: { x: 0, y: 1, z: 3.3 } }),
      component('render:camera3d', { fieldOfView: 42, near: 0.01, far: 100, primary: true, clearColor: '#101820' })]);
    object('game-60fcaf4fe9:character/light', [component('core:transform3d'), component('render:directional-light', {
      direction: { x: -0.5, y: -1, z: -1 }, intensity: 1.2, ambientIntensity: 0.3, shadowEnabled: true,
    })]);
    const originalRuntime = JSON.parse(readFileSync(join(root, 'scripts/runtime.json'), 'utf8'));
    const scene = { schemaVersion: '2.0.0-alpha.1', id: 'game-60fcaf4fe9:scene/character-review',
      name: 'Complete character animation review', space: '3d', objects };
    const clipList = ['idle_with_face', 'eye_blink_test', 'eye_gaze_test', 'gentle_expression_test'].map(name => clipsByName[name]);
    const script = `import {defineSystem,type SemanticId} from '@aigame/sdk';
const clips=${JSON.stringify(clipList)} as SemanticId[];
export const update=defineSystem({onFixedUpdate(ctx){
 const old=(ctx.getState()??{clip:0,held:false,changes:0,hidden:false,hideHeld:false}) as any;
 const held=Number(ctx.readInput('input:primary-action')||0)>0;
 const hideHeld=Number(ctx.readInput('input:hide-character')||0)>0;
 let clip=old.clip,changes=old.changes,hidden=old.hidden;
 if(held&&!old.held){clip=(clip+1)%clips.length;changes++;if(!ctx.controlAnimation)throw new Error('Animation control unavailable');ctx.controlAnimation({instance:'${instance}',control:{op:'play',clip:clips[clip],looping:true}});}
 if(hideHeld&&!old.hideHeld){hidden=!hidden;ctx.writeObjectState!('${actor}',{...ctx.readObject!('${actor}').local,visible:!hidden});}
 ctx.setState({tick:ctx.tick,clip,held,changes,hidden,hideHeld});
}});\n`;
    const runtime = { ...originalRuntime, version: 'game-project/9', rendering: { version: 'native-scene-render/1' },
      builtin_components: builtin, resource_catalog: 'assets/character-resources.json',
      animation: { version: 'native-scene-animation/2', source: 'animations/character-clocks.json', skins: 'animations/character-skins.json' },
      modules: [{ id: 'game-60fcaf4fe9:character/module', source: 'scripts/character-review.ts' }],
      systems: [{ id: 'game-60fcaf4fe9:character/review', module: 'game-60fcaf4fe9:character/module', export: 'update',
        writable: [clockKey, { object: actor, component: 'instance:transform3d' }], object_namespace: 'game-60fcaf4fe9' }],
      input_actions: { 'input:primary-action': 'number', 'input:hide-character': 'number' }, prefabs: [], seed: 7 };
    const bindChangeSet = await transact('Bind all character parts to one native clock and retain material textures', [
      fileOp('assets/character-resources.json', { version: 'native-resource-catalog/3', resources: [
        { id: asset.id, kind: 'mesh', projectPath: asset.path, sourceHash: asset.source.sourceHash, derivedHash: asset.sha256 },
      ] }),
      fileOp('animations/character-clocks.json', { version: 'native-animation-clocks/1', catalog: [{ id: source.animationId,
        ticks_per_second: source.ticksPerSecond, clips: source.clips.map(clip => ({ id: clip.id, duration_ticks: clip.durationTicks })) }],
        bindings: [{ id: instance, key: clockKey, animation: source.animationId }] }),
      fileOp('animations/character-skins.json', { version: 'native-animation-skins/1', bindings: skins }),
      fileOp('input/actions.json', { schemaVersion: '1.0.0', actions: [
        { id: 'input:primary-action', bindings: ['Space'] }, { id: 'input:hide-character', bindings: ['KeyH'] },
      ] }),
      fileOp('scripts/character-review.ts', script), fileOp(originalRuntime.scene, scene), fileOp('scripts/runtime.json', runtime),
    ]);
    const definition = prepareNativeProjectDefinition(root);
    assert.equal(definition.command.animation?.skins?.length, 9);
    const project = JSON.parse(readFileSync(join(root, 'project.aigame.json'), 'utf8'));
    const { payload } = prepareNativePlayerPackage(root, { id: project.id, name: project.name, version: '1' }, runtime.scene, project.engine.version);
    const packagePath = join(root, 'character.player.json');
    writeFileSync(packagePath, json(payload));
    writeFileSync(join(output, 'fixture.json'), json({ version: 'project-budget-character-fixture/1', root,
      projectVersion: runtime.version, actor, instance, clipList, clipsByName, bindings: skins.length,
      modelPath: prepared.modelPath, animationPath: prepared.animationPath, descriptorPath: prepared.descriptorPath,
      sourceHash: animationHash, resource: asset, importChangeSet, bindChangeSet, changes: records,
      originalManifestHash: hash(beforeManifest), packageVersion: payload.schemaVersion, packagePath,
      quality: { originalTextures: imageHashes(originalGlb), publishedTextures: imageHashes(publishedGlb),
        embeddedImagesByteEqual: true, originalGlbUnchanged: hash(readFileSync(join(root, String(importArgs.sourcePath)))) === importArgs.expectedSourceHash },
      inputScope: 'Synthetic semantic inputs; does not measure physical keyboard input-to-photon latency.' }));
    return { root, payload, prepared, records };
  } finally { registry.dispose(); }
}
