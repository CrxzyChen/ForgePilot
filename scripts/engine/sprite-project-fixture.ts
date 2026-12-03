import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { builtinComponentCapabilities } from '../../studio/contracts/component-definitions.ts';
import type {
  SceneDocument,
  SceneObjectDocument,
} from '../../studio/contracts/scene-documents.ts';
import { modelPng } from '../fixtures/model-png.ts';
export function createSpriteProject(parent: string, name = 'sprite-project') {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(parent, 'manager-' + name),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: parent,
    directoryName: name,
    name: 'Neutral64 sprite atlas',
    preset: 'empty-2d',
    initializeGit: false,
  });
  manager.closeProject();
  const put = (path: string, value: unknown) =>
    writeFileSync(
      join(root, path),
      typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n',
    );
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  const descriptors = builtinComponentCapabilities(['core', '2d']).flatMap(
    (c) => c.components,
  );
  const component = (type: string) => ({
    id: 'instance:' + type.split(':')[1],
    type,
    enabled: true,
    data: Object.fromEntries(
      descriptors
        .find((d) => d.type === type)!
        .fields.map((f) => [f.name, structuredClone(f.default)]),
    ),
  });
  const object = (id: string, order: number): SceneObjectDocument => ({
    id,
    name: id,
    parentId: null,
    enabled: true,
    visible: true,
    locked: false,
    order,
    components: [component('core:transform2d')],
  });
  const camera = object('fixture:camera', 0);
  camera.components.push(component('render:camera2d'));
  camera.components[1]!.data.clearColor = '#000000';
  const sprites = Array.from({ length: 64 }, (_, index) => {
    const sprite = object('fixture:sprite-' + index, index + 1);
    sprite.components[0]!.data.position = {
      x: ((index % 8) - 3.5) * 2,
      y: (Math.floor(index / 8) - 3.5) * 2,
    };
    sprite.components.push(component('render:sprite2d'));
    Object.assign(sprite.components[1]!.data, {
      texture: 'image:r15-atlas',
      filter: index % 2 ? 'linear' : 'nearest',
      size: { x: 1.5, y: 1.5 },
      layer: index % 3,
      atlasRegion: `${(index % 2) * 32},${(Math.floor(index / 2) % 2) * 32},32,32`,
    });
    if (index === 27) sprite.components[1]!.data.pivot = { x: 0.25, y: 0.75 };
    return sprite;
  });
  const scene: SceneDocument = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'scene:r15-sprites',
    name: 'Neutral64 atlas',
    space: '2d',
    objects: [camera, ...sprites],
  };
  const pixels = modelPng(
    64,
    255,
    64,
    [255, 255, 255],
    (x, y) =>
      x < 32
        ? y < 32
          ? [255, 0, 0]
          : [0, 0, 255]
        : y < 32
          ? [0, 255, 0]
          : [255, 255, 255],
    (x, y) =>
      x % 32 === 0 || y % 32 === 0 ? 0 : (x + y) % 7 === 0 ? 128 : 255,
  );
  mkdirSync(join(root, 'assets'), { recursive: true });
  writeFileSync(join(root, 'assets/atlas.png'), pixels);
  const replacement = modelPng(
    64,
    255,
    64,
    [255, 255, 255],
    () => [255, 255, 0],
    () => 255,
  );
  writeFileSync(join(root, 'assets/replacement.png'), replacement);
  put('assets/resources.json', {
    version: 'native-resource-catalog/3',
    resources: [
      {
        id: 'image:r15-replacement',
        kind: 'image',
        projectPath: 'assets/replacement.png',
        sourceHash: createHash('sha256').update(replacement).digest('hex'),
      },
      {
        id: 'image:r15-atlas',
        kind: 'image',
        projectPath: 'assets/atlas.png',
        sourceHash: createHash('sha256').update(pixels).digest('hex'),
      },
    ],
  });
  Object.assign(manifest, {
    version: 'game-project/9',
    rendering: { version: 'native-scene-render/1' },
    builtin_components: [
      'core:transform2d',
      'render:camera2d',
      'render:sprite2d',
    ],
    registry: 'capabilities/components.json',
    resource_catalog: 'assets/resources.json',
    modules: [{ id: 'fixture:module', source: 'scripts/sprites.ts' }],
    systems: [
      {
        id: 'fixture:system',
        module: 'fixture:module',
        export: 'update',
        object_namespace: 'fixture',
        writable: scene.objects.flatMap((o) =>
          o.components.map((c) => ({ object: o.id, component: c.id })),
        ),
      },
    ],
    input_actions: {},
    seed: 1501,
    prefabs: [],
  });
  put(manifest.scene, scene);
  put('scripts/runtime.json', manifest);
  put('capabilities/components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [],
  });
  put('input/actions.json', { schemaVersion: '2.0.0-alpha.1', actions: [] });
  put(
    'scripts/sprites.ts',
    `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
if(ctx.tick===1)ctx.writeField('fixture:sprite-0','instance:sprite2d','/atlasRegion','0,0,1,1');
if(ctx.tick===2)ctx.writeField('fixture:sprite-0','instance:sprite2d','/atlasRegion','1,1,1,1');
if(ctx.tick===3)ctx.writeField('fixture:sprite-1','instance:sprite2d','/filter','nearest');
if(ctx.tick===4)ctx.writeField('fixture:sprite-2','instance:sprite2d','/tint','#80808080');
if(ctx.tick===5)ctx.writeObjectState!('fixture:sprite-3',{...ctx.readObject!('fixture:sprite-3').local,visible:false});
if(ctx.tick===6)ctx.setComponentEnabled('fixture:sprite-4','instance:sprite2d',false);
if(ctx.tick===7)ctx.destroy('fixture:sprite-5');
if(ctx.tick===8)ctx.writeField('fixture:sprite-8','instance:sprite2d','/texture','image:r15-replacement');
if(ctx.tick===9){try{ctx.writeField('fixture:sprite-8','instance:sprite2d','/texture','image:missing');}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({badTextureRejected:true});return;}throw e;}throw Error('texture enum bypass');}
if(ctx.tick===10)ctx.writeObjectState!('fixture:sprite-7',{...ctx.readObject!('fixture:sprite-7').local,parent:'fixture:sprite-6'});
if(ctx.tick===11){ctx.writeField('fixture:sprite-6','instance:transform2d','/rotation',45);ctx.writeField('fixture:sprite-6','instance:transform2d','/scale/x',-1);}
}});`,
  );
  return {
    root,
    manifest,
    scene,
    put,
    files: [
      'scripts/runtime.json',
      'scripts/sprites.ts',
      manifest.scene,
      'capabilities/components.json',
      'input/actions.json',
      'assets/resources.json',
      'assets/atlas.png',
      'assets/replacement.png',
    ].map((path) => join(root, path)),
  };
}
