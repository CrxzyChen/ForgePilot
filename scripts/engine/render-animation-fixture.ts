import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { prepareAnimationImportSnapshot } from '../../studio/animation/animation-import-snapshot.ts';
import { planAnimationModel } from '../../studio/animation/animation-model-plan.ts';
import { exportModelGlb } from '../../studio/model/model-glb.ts';
import { parseAnimationSource } from '../../studio/resource-validation/animation-source.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import { neutralAnimationGlb } from '../r10/neutral-animation-glb.ts';
import type {
  SceneObjectDocument,
  SceneComponentDocument,
} from '../../studio/contracts/scene-documents.ts';

const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
/** Fresh authored fixture, never copied from historical build/evidence folders.
 * Current admitted basic skin content deliberately does not claim new lights,
 * controller/events/socket/root features; those remain explicit failure targets. */
export function createRenderAnimationFixture(parent: string, materials = 4) {
  assert([1, 4].includes(materials));
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(parent, 'manager'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: parent,
    directoryName: 'render-animation-' + materials,
    name: 'Neutral render and animation',
    preset: 'empty-3d',
    initializeGit: false,
  });
  manager.closeProject();
  const put = (path: string, data: unknown) => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(
      target,
      typeof data === 'string' || Buffer.isBuffer(data)
        ? data
        : JSON.stringify(data, null, 2) + '\n',
    );
  };
  const prepared = prepareAnimationImportSnapshot({
    bytes: neutralAnimationGlb(materials),
    importId: 'import:r15-neutral',
    animationId: 'animation:r15-neutral',
    meshResourceId: 'mesh:r15-neutral',
    ticksPerSecond: 60,
    missingNormals: 'reject',
  });
  assert(
    prepared.bundle && prepared.plan.result,
    JSON.stringify(prepared.plan),
  );
  for (const file of prepared.bundle.files) put(file.path, file.content);
  const model = planAnimationModel({
    imported: prepared.plan.result,
    modelId: 'model:r15-neutral',
    name: 'Neutral skinned grid',
  }).model;
  assert(model);
  const source = structuredClone(prepared.plan.result.source);
  assert.equal(source.skeletons[0]!.bones.length, 16);
  const boneIds = new Map(
    source.skeletons[0]!.bones.map((bone, i) => [bone.id, `bone:joint${i}`]),
  );
  for (const skeleton of source.skeletons) {
    skeleton.bones.forEach((bone, i) => {
      bone.id = boneIds.get(bone.id)!;
      bone.parentId = i === 1 ? 'bone:joint0' : i === 2 ? 'bone:joint1' : null;
      bone.pose.translation = i === 1 || i === 2 ? [0, 0.5, 0] : [0, 0, 0];
    });
  }
  for (const skin of source.skins) {
    for (const binding of skin.bindings) {
      binding.boneId = boneIds.get(binding.boneId)!;
      binding.inverseBindMatrix[13] =
        binding.boneId === 'bone:joint1'
          ? -0.5
          : binding.boneId === 'bone:joint2'
            ? -1
            : 0;
    }
    for (const vertex of skin.vertices) {
      for (const influence of vertex.influences)
        influence.boneId = boneIds.get(influence.boneId)!;
    }
  }
  for (const clip of source.clips) {
    for (const track of clip.tracks) {
      if (track.target.kind === 'bone')
        track.target.id = boneIds.get(track.target.id)!;
    }
  }
  assert.equal(source.skins.length, materials);
  assert.equal(
    source.skins.reduce((sum, skin) => sum + skin.vertices.length, 0),
    1536,
  );
  const names = ['idle', 'walk', 'attack'];
  source.clips = names.map((name, clipIndex) => {
    const clip = structuredClone(source.clips[0]!);
    clip.id = 'clip:' + name;
    clip.durationTicks = 60;
    clip.tracks.forEach((track, i) => {
      track.id = `track:r15-${name}-${i}`;
      track.keys.forEach((key, j) => {
        key.id = `key:r15-${name}-${i}-${j}`;
        if (track.path === 'translation')
          key.value = key.value.map(
            (value) => value * clipIndex,
          ) as typeof key.value;
        if (track.path === 'translation') {
          if (
            track.target.id === 'bone:joint1' ||
            track.target.id === 'bone:joint2'
          )
            key.value[1]! += 0.5;
          if (track.target.id === 'bone:joint0' && name === 'walk')
            key.value[0] = key.tick / 60;
        }
      });
    });
    return clip;
  });
  const resources = source.skins.map((skin, part) => {
    const partModel = {
      ...model,
      parts: model.parts.filter((p) => p.id === skin.meshPartId),
    };
    assert.equal(partModel.parts.length, 1);
    const glb = exportModelGlb(
      JSON.stringify(partModel),
      undefined,
      undefined,
      { includeSourceVertexIds: true },
    );
    const id = `mesh:r15-part-${part}`,
      projectPath = `assets/r15-part-${part}.glb`;
    put(projectPath, glb.bytes);
    skin.meshResourceId = id;
    return { id, kind: 'mesh', projectPath, sourceHash: sha(glb.bytes) };
  });
  // Native OBJ admission uses the original full cube geometry, not a degenerate
  // point/triangle substitute for the512 static drawables.
  const cube =
    'v -0.5 -0.5 -0.5\nv 0.5 -0.5 -0.5\nv 0.5 0.5 -0.5\nv -0.5 0.5 -0.5\nv -0.5 -0.5 0.5\nv 0.5 -0.5 0.5\nv 0.5 0.5 0.5\nv -0.5 0.5 0.5\nf 1 3 2\nf 1 4 3\nf 5 6 7\nf 5 7 8\nf 1 2 6\nf 1 6 5\nf 2 3 7\nf 2 7 6\nf 3 4 8\nf 3 8 7\nf 4 1 5\nf 4 5 8\n';
  put('assets/r15-cube.obj', cube);
  resources.push({
    id: 'mesh:r15-cube',
    kind: 'mesh',
    projectPath: 'assets/r15-cube.obj',
    sourceHash: sha(cube),
  });
  put('assets/resources.json', {
    version: 'native-resource-catalog/3',
    resources,
  });
  put('animations/source.animation.json', source);
  parseAnimationSource(JSON.stringify(source));
  const sourceHash = sha(
    readFileSync(join(root, 'animations/source.animation.json')),
  );
  const objects: SceneObjectDocument[] = [];
  const transform = (
    x: number,
    y: number,
    z: number,
    rx = 0,
  ): SceneComponentDocument => ({
    id: 'instance:t',
    type: 'core:transform3d',
    enabled: true,
    data: {
      position: { x, y, z },
      rotation: { x: rx, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
    },
  });
  const object = (
    id: string,
    components: SceneComponentDocument[],
    parentId: string | null = null,
  ) => {
    objects.push({
      id,
      name: id,
      enabled: true,
      visible: true,
      parentId,
      order: objects.length,
      components,
    });
  };
  object('render:camera', [
    transform(0, 25, 40, -30),
    {
      id: 'instance:camera',
      type: 'render:camera3d',
      enabled: true,
      data: {
        fieldOfView: 60,
        near: 0.1,
        far: 100,
        primary: true,
        clearColor: '#101820',
      },
    },
  ]);
  const mesh = (id: string): SceneComponentDocument => ({
    id: 'instance:mesh',
    type: 'render:mesh3d',
    enabled: true,
    data: { primitive: 'cube', mesh: id, material: '' },
  });
  const material = (): SceneComponentDocument => ({
    id: 'instance:material',
    type: 'render:material',
    enabled: true,
    data: { color: '#ffffff', roughness: 0.7, texture: '' },
  });
  for (let i = 0; i < 512; i++)
    object(`static:mesh-${i}`, [
      transform(-31 + (i % 32) * 2, 0, -15 + Math.floor(i / 32) * 2),
      mesh('mesh:r15-cube'),
      material(),
    ]);
  const bindings = [],
    skins = [];
  for (let actor = 0; actor < 32; actor++) {
    const id = 'actor:' + actor,
      instance = 'animation-instance:r15-' + actor;
    object(id, [
      transform(-10.5 + (actor % 8) * 3, 2, -4.5 + Math.floor(actor / 8) * 3),
      {
        id: 'instance:clock',
        type: 'animation:clock',
        enabled: true,
        data: {
          schemaVersion: '1.0.0',
          instanceId: instance,
          animationId: source.animationId,
          clipId: 'clip:idle',
          simulationTicksPerSecond: 60,
          anchorTick: 0,
          positionTick: actor,
          speedNumerator: 1,
          speedDenominator: 1,
          playing: true,
          loop: true,
        },
      },
    ]);
    bindings.push({
      id: instance,
      key: { object: id, component: 'instance:clock' },
      animation: source.animationId,
    });
    for (let part = 0; part < materials; part++) {
      const partId = `actor-part:a${actor}-p${part}`;
      object(
        partId,
        [transform(0, 0, 0), mesh(resources[part]!.id), material()],
        id,
      );
      skins.push({
        object: partId,
        component: 'instance:skin',
        instance,
        sourcePath: 'animations/source.animation.json',
        sourceHash,
        skinId: source.skins[part]!.id,
      });
    }
  }
  put('scenes/main.game.json', {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:r15-neutral',
    name: 'Neutral render and animation',
    space: '3d',
    objects,
  });
  put('capabilities/components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [],
  });
  put('input/actions.json', { schemaVersion: '1.0.0', actions: [] });
  put('animations/clocks.json', {
    version: 'native-animation-clocks/1',
    catalog: [
      {
        id: source.animationId,
        ticks_per_second: 60,
        clips: source.clips.map((clip) => ({
          id: clip.id,
          duration_ticks: clip.durationTicks,
        })),
      },
    ],
    bindings,
  });
  put('animations/skins.json', {
    version: 'native-animation-skins/1',
    bindings: skins,
  });
  const original = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  put(
    'scripts/render-animation.ts',
    `import {defineSystem,type SemanticId} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 if(!ctx.readAnimation||!ctx.controlAnimation)throw Error('selected animation unavailable');
 for(let actor=0;actor<32;actor++){
  const instance=('animation-instance:r15-'+actor) as SemanticId;
  const state=ctx.readAnimation(instance);
  if(state.instance!==instance)throw Error('clock identity');
  if(ctx.tick===120||ctx.tick===240)ctx.controlAnimation({instance,control:{op:'play',clip:ctx.tick===120?'clip:walk':'clip:attack',looping:true}});
  if(ctx.tick===300||ctx.tick===330)ctx.controlAnimation({instance,control:{op:ctx.tick===300?'pause':'resume'}});
  if(ctx.tick===360)ctx.controlAnimation({instance,control:{op:'speed',numerator:1,denominator:2}});
  if(ctx.tick===420)ctx.controlAnimation({instance,control:{op:'seek',position_tick:0}});
 }
 if(ctx.tick===90)ctx.writeField('static:mesh-0','instance:material','/roughness',.3);
 ctx.setState({tick:ctx.tick,actors:32,materials:${materials}});
}});
`,
  );
  put('scripts/runtime.json', {
    ...original,
    version: 'game-project/7',
    builtin_components: [
      'core:transform3d',
      'render:camera3d',
      'render:mesh3d',
      'render:material',
    ],
    resource_catalog: 'assets/resources.json',
    animation: {
      version: 'native-scene-animation/2',
      source: 'animations/clocks.json',
      skins: 'animations/skins.json',
    },
    modules: [{ id: 'render:module', source: 'scripts/render-animation.ts' }],
    systems: [
      {
        id: 'render:system',
        module: 'render:module',
        export: 'update',
        object_namespace: 'actor',
        writable: [
          ...bindings.map((binding) => binding.key),
          { object: 'static:mesh-0', component: 'instance:material' },
        ],
      },
    ],
    input_actions: {},
    seed: 1501,
    prefabs: [],
  });
  const definition = prepareNativeProjectDefinition(root);
  assert.equal(definition.command.animation!.bindings.length, 32);
  assert.equal(definition.command.animation!.skins!.length, 32 * materials);
  const packagePath = join(
    parent,
    'render-animation-package-' + materials + '.json',
  );
  writeFileSync(
    packagePath,
    JSON.stringify(
      prepareNativePlayerPackage(
        root,
        {
          id: 'fixture:r15-neutral',
          name: 'Neutral render and animation',
          version: '1',
        },
        'scenes/main.game.json',
        '0.4.0-preview.1',
      ).payload,
    ),
  );
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  return {
    root,
    files: [...files, packagePath],
    packagePath,
    definition,
    source,
    objects,
    materials,
    resources,
    frames: Array.from({ length: 720 }, () => []),
  };
}
