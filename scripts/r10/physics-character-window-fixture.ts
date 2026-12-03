import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SceneObjectDocument } from '../../studio/contracts/scene-documents.ts';

/** Author a matching Y capsule as ordinary OBJ resource; no runtime-only geometry. */
function capsuleObj() {
  const vertices: number[][] = [[0, -0.75, 0]];
  const rings: number[][] = [];
  for (const [center, first, last] of [
    [-0.5, -5, 0],
    [0.5, 0, 5],
  ]) {
    for (let latitude = first!; latitude <= last!; latitude++) {
      const angle = (latitude * Math.PI) / 12;
      const ring: number[] = [];
      for (let i = 0; i < 24; i++) {
        const azimuth = (i * Math.PI) / 12;
        vertices.push([
          0.25 * Math.cos(angle) * Math.cos(azimuth),
          center! + 0.25 * Math.sin(angle),
          0.25 * Math.cos(angle) * Math.sin(azimuth),
        ]);
        ring.push(vertices.length);
      }
      rings.push(ring);
    }
  }
  vertices.push([0, 0.75, 0]);
  const faces: number[][] = [];
  for (let i = 0; i < 24; i++) {
    const next = (i + 1) % 24;
    faces.push([1, rings[0]![i]!, rings[0]![next]!]);
    for (let j = 0; j < rings.length - 1; j++) {
      const a = rings[j]!,
        b = rings[j + 1]!;
      faces.push([a[i]!, b[i]!, b[next]!], [a[i]!, b[next]!, a[next]!]);
    }
    const top = rings.at(-1)!;
    faces.push([top[i]!, vertices.length, top[next]!]);
  }
  return (
    vertices
      .map((v) => `v ${v.join(' ')}`)
      .concat(faces.map((f) => `f ${f.join(' ')}`))
      .join('\n') + '\n'
  );
}

export function authorCharacterWindowFixture(root: string, auto: boolean) {
  const put = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value));
  const project = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  );
  project.capabilities.push('3d');
  put('project.aigame.json', project);
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  Object.assign(manifest, {
    version: 'game-project/7',
    prefabs: [],
    builtin_components: [
      'core:transform3d',
      'physics:collider3d',
      'physics:rigidbody3d',
      'render:mesh3d',
      'render:material',
      'render:camera3d',
    ],
    resource_catalog: 'assets/native-resources.json',
    physics: {
      version: 'native-scene-physics/1',
      dimension: '3d',
      gravity: [0, 0, 0],
      capacity: 8,
      layers: [{ name: 'solid', collidesWith: ['solid'] }],
    },
    input_actions: { 'input:move': 'number' },
    modules: [{ id: 'fixture:module', source: 'scripts/character.ts' }],
    systems: [
      {
        id: 'fixture:system',
        module: 'fixture:module',
        export: 'run',
        writable: [{ object: 'fixture:body', component: 'instance:t' }],
        object_namespace: 'fixture',
      },
    ],
  });
  put('scripts/runtime.json', manifest);
  put('input/actions.json', {
    schemaVersion: '1.0.0',
    actions: [{ id: 'input:move', bindings: ['KeyD'] }],
  });
  const object = (
    id: string,
    position: number[],
    scale = [1, 1, 1],
    parentId: string | null = null,
  ): SceneObjectDocument => ({
    id,
    name: id,
    parentId,
    enabled: true,
    visible: true,
    locked: false,
    order: 0,
    components: [
      {
        id: 'instance:t',
        type: 'core:transform3d',
        enabled: true,
        data: {
          position: { x: position[0], y: position[1], z: position[2] },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: scale[0], y: scale[1], z: scale[2] },
        },
      },
    ],
  });
  const visual = (o: SceneObjectDocument, color: string, mesh = '') =>
    o.components.push(
      {
        id: 'instance:mesh',
        type: 'render:mesh3d',
        enabled: true,
        data: { primitive: 'cube', mesh, material: '' },
      },
      {
        id: 'instance:material',
        type: 'render:material',
        enabled: true,
        data: { color, roughness: 0.7, texture: '' },
      },
    );
  const collider = (o: SceneObjectDocument, shape: string, size: number[]) =>
    o.components.push({
      id: 'instance:collider',
      type: 'physics:collider3d',
      enabled: true,
      data: {
        shape,
        size: { x: size[0], y: size[1], z: size[2] },
        offset: { x: 0, y: 0, z: 0 },
        isTrigger: false,
        layer: 'solid',
      },
    });
  const body = object('fixture:body', [-1, 0.76, 0]);
  collider(body, 'capsule', [0.5, 1.5, 0.5]);
  body.components.push({
    id: 'instance:rigid',
    type: 'physics:rigidbody3d',
    enabled: true,
    data: {
      bodyType: 'kinematic',
      velocity: { x: 0, y: 0, z: 0 },
      gravityScale: 0,
      mass: 1,
      linearDamping: 0,
    },
  });
  visual(body, '#44ddff', 'fixture:capsule');
  const floor = object('fixture:floor', [0, -0.1, 0]);
  collider(floor, 'box', [20, 0.2, 20]);
  const floorVisual = object(
    'fixture:floor-visual',
    [0, 0, 0],
    [20, 0.2, 20],
    floor.id,
  );
  visual(floorVisual, '#56616b');
  const wall = object('fixture:wall', [1, 1, 0]);
  collider(wall, 'box', [0.2, 2, 4]);
  const wallVisual = object(
    'fixture:wall-visual',
    [0, 0, 0],
    [0.2, 2, 4],
    wall.id,
  );
  visual(wallVisual, '#ee9944');
  const camera = object('fixture:camera', [0, 3, 8]);
  camera.components[0]!.data.rotation = { x: -15, y: 0, z: 0 };
  camera.components.push({
    id: 'instance:camera',
    type: 'render:camera3d',
    enabled: true,
    data: {
      fieldOfView: 50,
      near: 0.1,
      far: 100,
      primary: true,
      clearColor: '#101820',
    },
  });
  put('scenes/main.game.json', {
    schemaVersion: '2.0.0-alpha.1',
    id: 'fixture:scene',
    name: 'Character window',
    space: '3d',
    objects: [body, floor, floorVisual, wall, wallVisual, camera],
  });
  mkdirSync(join(root, 'assets'), { recursive: true });
  const mesh = capsuleObj();
  writeFileSync(join(root, 'assets/capsule.obj'), mesh);
  put('assets/native-resources.json', {
    version: 'native-resource-catalog/1',
    resources: [
      {
        id: 'fixture:capsule',
        kind: 'mesh',
        projectPath: 'assets/capsule.obj',
        sourceHash: createHash('sha256').update(mesh).digest('hex'),
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/character.ts'),
    `import {defineSystem} from '@aigame/sdk';
export const run=defineSystem({onFixedUpdate(ctx){
 if(!ctx.moveCharacter || !ctx.readCharacterMovement)throw Error('character SDK unavailable');
 if(${auto} || ctx.readInput('input:move')===1)ctx.moveCharacter({body:'fixture:body',translation:[.02,-.1,.01]});
 ctx.setState({tick:ctx.tick,result:ctx.readCharacterMovement('fixture:body')});
}});`,
  );
}
