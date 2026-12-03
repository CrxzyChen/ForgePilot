import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { SceneComponentDocument } from '../../studio/contracts/scene-documents.ts';

export const motionBodyId = (index: number) =>
  `motion:body-${String(index).padStart(3, '0')}`;
/** Ordinary authored scenes; no injection of compiled solver handles or runtime internals. */
export function createMotionFixture(parent: string, name = 'neutral-motion') {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(parent, 'manager-' + name),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: parent,
    directoryName: name,
    name: 'Neutral motion',
    preset: 'empty-3d',
    initializeGit: false,
  });
  manager.closeProject();
  const put = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value, null, 2) + '\n');
  const original = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  const manifests = ['scripts/motion-2d.json', 'scripts/runtime.json'];
  const scenes = ['scenes/motion-2d.game.json', 'scenes/main.game.json'];
  put('capabilities/components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [],
  });
  const obstacle = (index: number) => ({
    id: 'obstacle:' + index,
    min: [9.75, 0, -15.25 + 2 * index],
    max: [10.25, 2, -14.75 + 2 * index],
  });
  for (let sceneIndex = 0; sceneIndex < 2; sceneIndex++) {
    const dim = sceneIndex === 0 ? '2d' : '3d';
    const vector = (x: number, y: number, z = 0) =>
      dim === '3d' ? { x, y, z } : { x, y };
    const objects = Array.from({ length: 256 }, (_, index) => {
      const nav = dim === '3d' && index < 64,
        character = dim === '3d' && index >= 64 && index < 96;
      const floor = index === 112,
        wall = dim === '3d' && index >= 96 && index < 112;
      const moving = nav || character || index >= 113;
      const position = nav
        ? vector(-16 + 3 * (index % 8), 0.76, -16 + 3 * Math.floor(index / 8))
        : character
          ? vector(
              -16 + 2 * ((index - 64) % 8),
              0.76,
              10 + 2 * Math.floor((index - 64) / 8),
            )
          : floor
            ? vector(0, -0.1, 0)
            : wall
              ? vector(10, 1, -15 + 2 * (index - 96))
              : dim === '3d'
                ? vector(
                    -18 + (index % 16) * 2.3,
                    4 + Math.floor(index / 16) * 2.3,
                    -18,
                  )
                : vector(
                    -18 + (index % 16) * 2.3,
                    4 + Math.floor(index / 16) * 2.3,
                  );
      const components: SceneComponentDocument[] = [
        {
          id: 'instance:t',
          type: `core:transform${dim}`,
          enabled: true,
          data: {
            position,
            rotation: dim === '3d' ? vector(0, 0, 0) : 0,
            scale: vector(1, 1, 1),
          },
        },
        {
          id: 'instance:c',
          type: `physics:collider${dim}`,
          enabled: true,
          data: {
            shape: nav || character ? 'capsule' : 'box',
            size:
              nav || character
                ? vector(0.5, 1.5, 0.5)
                : floor
                  ? vector(40, 0.2, 40)
                  : wall
                    ? vector(0.5, 2, 0.5)
                    : vector(0.5, 0.5, 0.5),
            offset: vector(0, 0, 0),
            isTrigger: index === 111 && dim === '2d',
            layer: index === 111 && dim === '2d' ? 'trigger' : 'solid',
          },
        },
        {
          id: 'instance:r',
          type: `physics:rigidbody${dim}`,
          enabled: true,
          data: {
            bodyType:
              nav || character ? 'kinematic' : moving ? 'dynamic' : 'static',
            velocity: vector(0, 0, 0),
            gravityScale: moving && !nav && !character ? 1 : 0,
            mass: 1,
            linearDamping: 0,
          },
        },
      ];
      return {
        id: motionBodyId(index),
        name: 'Body ' + index,
        enabled: true,
        visible: true,
        parentId: null,
        order: index,
        components,
      };
    });
    put(scenes[sceneIndex]!, {
      schemaVersion: '2.0.0-alpha.1',
      id: 'motion:scene-' + dim,
      name: 'Motion ' + dim,
      space: dim,
      objects,
    });
    writeFileSync(
      join(root, `scripts/motion-${dim}.ts`),
      `import {defineSystem,type Json,type GameContext,type SemanticId} from '@aigame/sdk';
type State={contacts?:number;updates?:number;lastContact?:Json;arrived?:number;snapshotTick?:number};
export const update=defineSystem({
 onEvent(event,ctx){const state=(ctx.getState()||{}) as State;if(event.type==='core:physics-contact')ctx.setState({...state,contacts:(state.contacts||0)+1,lastContact:event.payload});},
 onFixedUpdate(ctx){
  const state=(ctx.getState()||{}) as State;
  if(!ctx.queryPhysicsSnapshot||!ctx.commandPhysics)throw Error('physics SDK missing');
  const query=ctx.queryPhysicsSnapshot({dimension:'${dim}',kind:'ray',origin:${dim === '3d' ? '[0,5,0]' : '[0,5]'},direction:${dim === '3d' ? '[0,-1,0]' : '[0,-1]'},distance:20,limit:16});
  if(query.snapshotTick!==ctx.tick)throw Error('stale query');
  ${
    dim === '3d'
      ? `if(!ctx.moveCharacter||!ctx.navigate||!ctx.readNavigation||!ctx.updateNavigationObstacles||!ctx.readNavigationMesh)throw Error('selected 3d SDK missing');
  for(let index=64;index<96;index++)ctx.moveCharacter({body:('motion:body-'+String(index).padStart(3,'0')) as SemanticId,translation:[.005,-.1,0]});
  if(ctx.tick===0)for(let index=0;index<64;index++)ctx.navigate({agent:('agent:'+index) as SemanticId,target:[-16+3*(index%8)+1.5,.1,-16+3*Math.floor(index/8)]});
  if([0,30,90,120].includes(ctx.tick)){
   const mesh=ctx.readNavigationMesh();
   const changes:Parameters<NonNullable<GameContext['updateNavigationObstacles']>>[0]['changes']=Array.from({length:16},(_,index)=>ctx.tick===90?{op:'remove',id:('obstacle:'+index) as SemanticId}:{op:'upsert',obstacle:{id:('obstacle:'+index) as SemanticId,min:[9.75,0,-15.25+2*index],max:[10.25,2,-14.75+2*index]}});
   ctx.updateNavigationObstacles({expectedRevision:mesh.revision,changes});
  }
  let arrived=0;for(let index=0;index<64;index++){const result=ctx.readNavigation(('agent:'+index) as SemanticId);if(result?.following==='Arrived')arrived++;}
  state.arrived=arrived;`
      : ''
  }
  state.updates=(state.updates||0)+1;state.contacts=state.contacts||0;state.snapshotTick=query.snapshotTick;ctx.setState(state);
 }
});\n`,
    );
    put(manifests[sceneIndex]!, {
      ...original,
      version: dim === '3d' ? 'game-project/7' : 'game-project/6',
      scene: scenes[sceneIndex],
      seed: contract.fixture.seed,
      persistence: 'native-persistence-mailbox/1',
      prefabs: [],
      builtin_components: [
        `core:transform${dim}`,
        `physics:collider${dim}`,
        `physics:rigidbody${dim}`,
      ],
      modules: [{ id: 'motion:module', source: `scripts/motion-${dim}.ts` }],
      systems: [
        {
          id: 'motion:system',
          module: 'motion:module',
          export: 'update',
          object_namespace: 'motion',
          writable: objects
            .filter((_, index) => dim === '3d' && index < 96)
            .map((o) => ({ object: o.id, component: 'instance:t' })),
        },
      ],
      input_actions: { 'motion:action': 'number' },
      physics: {
        version: contract.sdk.physicsSelection,
        dimension: dim,
        gravity: dim === '3d' ? [0, -9.81, 0] : [0, -9.81],
        capacity: 256,
        layers: [
          { name: 'solid', collidesWith: ['solid', 'trigger'] },
          { name: 'trigger', collidesWith: ['solid'] },
        ],
      },
      ...(dim === '3d'
        ? {
            navigation: {
              version: contract.sdk.navigationSelection,
              source: 'navigation/main.json',
            },
          }
        : {}),
    });
  }
  const vertices: number[][] = [],
    triangles: number[][] = [];
  for (let z = 0; z <= 40; z++)
    for (let x = 0; x <= 40; x++) vertices.push([x - 20, 0, z - 20]);
  for (let z = 0; z < 40; z++)
    for (let x = 0; x < 40; x++) {
      const a = z * 41 + x,
        b = a + 41;
      triangles.push([a, b, a + 1], [a + 1, b, b + 1]);
    }
  mkdirSync(join(root, 'navigation'), { recursive: true });
  put('navigation/main.json', {
    version: 'native-navigation/1',
    id: 'navigation:motion',
    geometry: { vertices, triangles },
    config: contract.fixture.navigationConfig,
    agents: Array.from({ length: 64 }, (_, index) => ({
      id: 'agent:' + index,
      body: motionBodyId(index),
      anchor_offset: contract.fixture.characterShape.anchorOffset,
      speed: contract.fixture.navigationSpeed,
      arrival_distance: contract.fixture.arrivalDistance,
    })),
    obstacle_writers: ['motion:system'],
  });
  put('input/actions.json', {
    schemaVersion: '1.0.0',
    actions: [{ id: 'motion:action', bindings: ['KeyD'] }],
  });
  const definitions = manifests.map((manifest) =>
    prepareNativeProjectDefinition(root, manifest),
  );
  const project = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  );
  const prepared = prepareNativePlayerPackage(
    root,
    { id: project.id, name: 'Neutral motion', version: '1' },
    scenes[1]!,
    '0.4.0-preview.1',
  );
  put('player-package.json', prepared.payload);
  const frames = Array.from({ length: 720 }, (_, tick) =>
    tick % 5 === 0
      ? [
          {
            action: 'motion:action',
            phase: 'value' as const,
            value: (tick / 5) % 2,
          },
        ]
      : [],
  );
  put('r14-fixture.json', {
    identity: contract.fixture.id,
    contract: contract.version,
    counts: definitions.map((d) => ({
      bodies: d.command.physics?.world.bodies.length,
      agents: d.command.navigation?.agents.length ?? 0,
      components: d.command.components.length,
    })),
    obstacles: Array.from({ length: 16 }, (_, i) => obstacle(i)),
    frames,
  });
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name));
  return {
    root,
    manifests,
    scenes,
    definitions,
    frames,
    prepared,
    packagePath: join(root, 'player-package.json'),
    files,
  };
}
