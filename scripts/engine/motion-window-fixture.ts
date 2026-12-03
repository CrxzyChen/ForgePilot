import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMotionFixture } from './motion-fixture.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';

/** Delivery variant: all256 physical bodies retained; two render-only objects
 * expose real input consumption without changing the frozen hot workload. */
export function createMotionWindowFixture(parent: string, index = 0) {
  const fixture = createMotionFixture(parent, 'motion-window-' + index);
  const dim = index ? '3d' : '2d';
  const scenePath = join(fixture.root, fixture.scenes[index]!);
  const scene = JSON.parse(readFileSync(scenePath, 'utf8'));
  const object = (id: string, order: number, components: unknown[]) => ({
    id,
    name: id,
    enabled: true,
    visible: true,
    parentId: null,
    order,
    components,
  });
  scene.objects.push(
    object('motion:window-marker', 256, [
      {
        id: 'instance:t',
        type: 'core:transform2d',
        enabled: true,
        data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
      },
      {
        id: 'instance:shape',
        type: 'render:shape2d',
        enabled: true,
        data: {
          shape: 'rectangle',
          size: { x: 2, y: 2 },
          color: '#e7b85d',
          layer: 100,
        },
      },
    ]),
    object('motion:window-camera', 257, [
      {
        id: 'instance:camera',
        type: 'render:camera2d',
        enabled: true,
        data: { zoom: 1, primary: true, clearColor: '#101820' },
      },
    ]),
  );
  if (index) {
    scene.objects[256].components = [
      {
        id: 'instance:t',
        type: 'core:transform3d',
        enabled: true,
        data: {
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: -45, y: 0, z: 0 },
          scale: { x: 2, y: 2, z: 2 },
        },
      },
      {
        id: 'instance:mesh',
        type: 'render:mesh3d',
        enabled: true,
        data: { primitive: 'cube', mesh: '', material: '' },
      },
      {
        id: 'instance:shape',
        type: 'render:material',
        enabled: true,
        data: { color: '#e7b85d', roughness: 0.7, texture: '' },
      },
    ];
    scene.objects[257].components = [
      {
        id: 'instance:t',
        type: 'core:transform3d',
        enabled: true,
        data: {
          position: { x: 0, y: 0, z: 5 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      },
      {
        id: 'instance:camera',
        type: 'render:camera3d',
        enabled: true,
        data: {
          fieldOfView: 60,
          near: 0.1,
          far: 1000,
          primary: true,
          clearColor: '#101820',
        },
      },
    ];
  }
  writeFileSync(scenePath, JSON.stringify(scene));
  const manifest = JSON.parse(
    readFileSync(join(fixture.root, fixture.manifests[index]!), 'utf8'),
  );
  manifest.physics.version = 'native-scene-physics/2';
  manifest.physics.layers.forEach((layer: { restitution: number }) => {
    layer.restitution = 0;
  });
  manifest.builtin_components.push(
    ...(index
      ? ['render:mesh3d', 'render:material', 'render:camera3d']
      : ['render:shape2d', 'render:camera2d']),
  );
  manifest.systems[0].writable.push(
    {
      object: 'motion:window-marker',
      component: 'instance:shape',
    },
    { object: 'motion:body-113', component: 'instance:t' },
  );
  writeFileSync(
    join(fixture.root, 'scripts/runtime.json'),
    JSON.stringify(manifest),
  );
  const sourcePath = join(fixture.root, 'scripts/motion-' + dim + '.ts');
  const source = readFileSync(sourcePath, 'utf8');
  writeFileSync(
    sourcePath,
    source.replace(
      'onFixedUpdate(ctx){',
      `onFixedUpdate(ctx){
    const action=Number(ctx.readInput('motion:action')||0);
    ctx.writeField('motion:window-marker','instance:shape','/color',action?'#23a1e7':'#e7b85d');
    if(!ctx.commandPhysics)throw Error('physics SDK missing');
    ctx.commandPhysics({dimension:'${dim}',commands:[{kind:'velocity',body:'motion:body-113',value:${index ? '[action*2,0,0]' : '[action*2,0]'}}]});`,
    ),
  );
  const definition = prepareNativeProjectDefinition(fixture.root);
  if (
    definition.command.physics?.world.bodies.length !== 256 ||
    definition.command.physics.version !== 'native-physics/4'
  )
    throw Error('Window workload changed');
  if ((definition.command.navigation?.agents.length ?? 0) !== (index ? 64 : 0))
    throw Error('Navigation workload changed');
  const packagePath = join(parent, 'motion-window-package-' + index + '.json');
  writeFileSync(
    packagePath,
    JSON.stringify(
      prepareNativePlayerPackage(
        fixture.root,
        {
          id: 'fixture:r14-motion-window',
          name: 'Neutral R14 motion window',
          version: '1',
        },
        fixture.scenes[index]!,
        '0.4.0-preview.1',
      ).payload,
    ),
  );
  return { ...fixture, packagePath, files: [...fixture.files, packagePath] };
}
