import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R13-SCENE-PERSISTENCE-CONTRACT.json' with { type: 'json' };
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { prepareNativePlayerPackage } from '../../studio/workspace/player-build-service.ts';
import type { SceneComponentDocument } from '../../studio/contracts/scene-documents.ts';

export const saveObjectId = (index: number) =>
  `fixture:object-${String(index).padStart(3, '0')}`;
export const saveSceneId = (index: number) => `fixture:scene-${index}`;
export function createSceneSaveFixture(
  parent: string,
  name = 'neutral-scene-save',
) {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(parent, 'manager-' + name),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: parent,
    directoryName: name,
    name: 'Neutral scene save',
    preset: 'empty-2d',
    initializeGit: false,
  });
  manager.closeProject();
  const put = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value, null, 2) + '\n');
  const original = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  const stateFields = ['n', 'input', 'random', 'events'].map((name) => ({
    name,
    type: 'number',
    default: 0,
  }));
  put('capabilities/components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [
      ...Array.from({ length: 4 }, (_, group) => ({
        type: `fixture:group-${group}`,
        label: `Group ${group}`,
        fields: stateFields,
      })),
      {
        type: 'fixture:aux',
        label: 'Auxiliary',
        fields: [{ name: 'n', type: 'number', default: 0 }],
      },
    ],
  });
  const manifests = [
    'scripts/runtime.json',
    'scripts/scene-1.json',
    'scripts/scene-2.json',
  ];
  const scenePaths = [
    'scenes/main.game.json',
    'scenes/second.game.json',
    'scenes/third.game.json',
  ];
  for (let sceneIndex = 0; sceneIndex < contract.fixture.scenes; sceneIndex++) {
    const dim = sceneIndex === 2 ? '3d' : '2d';
    const vector = (x: number, y = x, z = x) =>
      dim === '3d' ? { x, y, z } : { x, y };
    const physical = sceneIndex > 0;
    const objects = Array.from(
      { length: contract.fixture.objectsPerScene },
      (_, index) => {
        const agent =
          sceneIndex === 2 && index < contract.fixture.navigationAgents;
        const components: SceneComponentDocument[] = [
          {
            id: 'instance:state',
            type: `fixture:group-${Math.floor(index / 64)}`,
            enabled: true,
            data: { n: 0, input: 0, random: 0, events: 0 },
          },
          {
            id: 'instance:t',
            type: `core:transform${dim}`,
            enabled: true,
            data: {
              position: vector(
                -12 + (index % 8) * 3,
                agent ? 0.76 : 1 + Math.floor(index / 8),
                -10 + Math.floor(index / 8) * 2,
              ),
              rotation: dim === '3d' ? vector(0) : 0,
              scale: vector(1),
            },
          },
          {
            id: 'instance:aux-a',
            type: 'fixture:aux',
            enabled: true,
            data: { n: index },
          },
          {
            id: 'instance:aux-b',
            type: 'fixture:aux',
            enabled: true,
            data: { n: sceneIndex },
          },
        ];
        if (
          physical &&
          index < contract.fixture.physicalBodiesPerPhysicalScene
        ) {
          components.push(
            {
              id: 'instance:c',
              type: `physics:collider${dim}`,
              enabled: true,
              data: {
                shape: agent ? 'capsule' : 'box',
                size: agent ? vector(0.5, 1.5, 0.5) : vector(0.5),
                offset: vector(0),
                isTrigger: false,
                layer: 'solid',
              },
            },
            {
              id: 'instance:r',
              type: `physics:rigidbody${dim}`,
              enabled: true,
              data: {
                bodyType: agent ? 'kinematic' : 'dynamic',
                // The selected character controller admits zero-velocity
                // kinematic capsules; its own committed navigation moves them.
                velocity: vector(agent ? 0 : 0.1, 0, 0),
                gravityScale: 0,
                mass: 1,
                linearDamping: 0,
              },
            },
          );
        }
        return {
          id: saveObjectId(index),
          name: `Object ${index}`,
          enabled: true,
          visible: true,
          parentId: null,
          order: index,
          components,
        };
      },
    );
    put(scenePaths[sceneIndex]!, {
      schemaVersion: '2.0.0-alpha.1',
      id: saveSceneId(sceneIndex),
      name: `Scene ${sceneIndex}`,
      space: dim,
      objects,
    });
    const modules = Array.from(
      { length: contract.fixture.systemsPerScene },
      (_, group) => ({
        id: `fixture:module-${group}`,
        source: `scripts/scene-${sceneIndex}-group-${group}.ts`,
      }),
    );
    for (let group = 0; group < modules.length; group++) {
      const navigation =
        sceneIndex === 2 && group === 0
          ? `if(ctx.tick===0){if(!ctx.navigate)throw Error('selected navigation SDK missing');
         for(let index=0;index<8;index++)ctx.navigate({agent:'agent:route-'+index,target:[12,0.1,-10+index*2]});}`
          : '';
      const persistence =
        group === 0
          ? `
        if(state.request){const result=ctx.takePersistenceResult(state.request);if(result){state.result=result;state.request=null;}}
        const command=ctx.readInput('fixture:command')||0;
        if(command && command!==state.previousCommand){
          const slot='slot-'+Math.max(0,Math.min(3,Math.floor(ctx.readInput('fixture:slot')||0)));
          if(command===1)state.request=ctx.requestSave(slot);
          else if(command===2)state.request=ctx.requestLoad(slot);
          else if(command===3)state.request=ctx.requestScene('fixture:scene-'+Math.max(0,Math.min(2,Math.floor(ctx.readInput('fixture:scene')||0))));
        }
        state.previousCommand=command;`
          : '';
      writeFileSync(
        join(root, modules[group]!.source),
        `import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({
 onEvent(event,ctx){const state=ctx.getState()||{};ctx.setState({...state,events:(state.events||0)+1,lastEvent:event.payload});},
 onFixedUpdate(ctx){
  const page=ctx.queryComponents('fixture:group-${group}',null,256);
  if(page.keys.length!==64||page.next!==null)throw Error('membership mismatch');
  const values=ctx.readBatch(page.keys.map(key=>({...key,pointer:'/n'})));
  const input=ctx.readInput('fixture:action')||0, random=ctx.randomU32(), state=ctx.getState()||{};
  const writes=page.keys.flatMap((key,index)=>{
    if(values[index]!==ctx.tick)throw Error('restored component/tick mismatch');
    return [{...key,pointer:'/n',value:values[index]+1},{...key,pointer:'/input',value:input},
      {...key,pointer:'/random',value:random},{...key,pointer:'/events',value:state.events||0}];
  });
  for(let start=0;start<writes.length;start+=64)ctx.writeBatch(writes.slice(start,start+64));
  ${navigation}
  ${persistence}
  ctx.setState({...state,updates:(state.updates||0)+1,events:state.events||0});
  if(ctx.tick%60===0)ctx.emit('fixture:signal',{group:${group},scene:${sceneIndex},tick:ctx.tick});
 }
});\n`,
      );
    }
    const manifest = {
      ...original,
      version: dim === '3d' ? 'game-project/7' : 'game-project/6',
      scene: scenePaths[sceneIndex],
      seed: contract.fixture.seed,
      persistence: 'native-persistence-mailbox/2',
      prefabs: [],
      builtin_components: [
        `core:transform${dim}`,
        ...(physical
          ? [`physics:collider${dim}`, `physics:rigidbody${dim}`]
          : []),
      ],
      modules,
      systems: modules.map((module, group) => ({
        id: `fixture:system-${group}`,
        module: module.id,
        export: 'update',
        object_namespace: 'fixture',
        writable: [
          ...objects.slice(group * 64, (group + 1) * 64).map((object) => ({
            object: object.id,
            component: 'instance:state',
          })),
          ...(sceneIndex === 2 && group === 0
            ? objects.slice(0, 8).map((object) => ({
                object: object.id,
                component: 'instance:t',
              }))
            : []),
        ],
      })),
      input_actions: {
        'fixture:action': 'number',
        'fixture:command': 'number',
        'fixture:slot': 'number',
        'fixture:scene': 'number',
      },
      ...(physical
        ? {
            physics: {
              version: 'native-scene-physics/1',
              dimension: dim,
              gravity: dim === '3d' ? [0, 0, 0] : [0, 0],
              capacity: 32,
              layers: [{ name: 'solid', collidesWith: ['solid'] }],
            },
          }
        : {}),
      ...(sceneIndex === 2
        ? {
            navigation: {
              version: 'native-scene-navigation/1',
              source: 'navigation/main.json',
            },
          }
        : {}),
    };
    put(manifests[sceneIndex]!, manifest);
  }
  const vertices: number[][] = [],
    triangles: number[][] = [];
  const [gridWidth, gridHeight] = contract.fixture.navigationGrid;
  for (let z = 0; z <= gridHeight!; z++)
    for (let x = 0; x <= gridWidth!; x++)
      vertices.push([x - gridWidth! / 2, 0, z - gridHeight! / 2]);
  for (let z = 0; z < gridHeight!; z++)
    for (let x = 0; x < gridWidth!; x++) {
      const first = z * (gridWidth! + 1) + x,
        next = first + gridWidth! + 1;
      triangles.push([first, next, first + 1], [first + 1, next, next + 1]);
    }
  mkdirSync(join(root, 'navigation'));
  put('navigation/main.json', {
    version: 'native-navigation/1',
    id: 'navigation:room',
    geometry: { vertices, triangles },
    config: {
      radius: 0.3,
      height: 1.8,
      cell_size: 0.15,
      cell_height: 0.1,
      climb: 0.2,
      slope_degrees: 45,
    },
    agents: Array.from(
      { length: contract.fixture.navigationAgents },
      (_, index) => ({
        id: `agent:route-${index}`,
        body: saveObjectId(index),
        anchor_offset: [0, -0.66, 0],
        speed: 2,
        arrival_distance: 0.15,
      }),
    ),
  });
  put('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: Object.fromEntries(
      manifests.map((manifest, index) => [saveSceneId(index), { manifest }]),
    ),
  });
  put('input/actions.json', {
    schemaVersion: '1.0.0',
    actions: Object.keys({ action: 0, command: 0, slot: 0, scene: 0 }).map(
      (key) => ({
        id: 'fixture:' + key,
        bindings: key === 'action' ? ['KeyD'] : [],
      }),
    ),
  });
  const definitions = manifests.map((manifest) =>
    prepareNativeProjectDefinition(root, manifest),
  );
  const project = JSON.parse(
    readFileSync(join(root, 'project.aigame.json'), 'utf8'),
  );
  const prepared = prepareNativePlayerPackage(
    root,
    { id: project.id, name: 'Neutral R13 save', version: '1' },
    scenePaths[0]!,
    '0.4.0-preview.1',
  );
  const packagePath = join(root, 'player-package.json');
  put('player-package.json', prepared.payload);
  const frames = Array.from({ length: contract.fixture.ticks }, (_, tick) =>
    tick % 5 === 0
      ? [
          {
            action: 'fixture:action',
            phase: 'value' as const,
            value: (tick / 5) % 2,
          },
        ]
      : [],
  );
  put('r13-fixture.json', {
    identity: contract.fixture.id,
    contract: contract.version,
    seed: contract.fixture.seed,
    scenes: definitions.map((definition, index) => ({
      id: saveSceneId(index),
      manifest: manifests[index],
      objects: definition.scene.objects.length,
      components: definition.command.components.length,
      physicalBodies: definition.command.physics?.world.bodies.length ?? 0,
      agents: definition.command.navigation?.agents.length ?? 0,
      projectRevision: definition.command.project_revision,
    })),
    frames,
  });
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => join(item.parentPath, item.name));
  return {
    root,
    manifests,
    scenePaths,
    definitions,
    frames,
    packagePath,
    prepared,
    files,
  };
}
