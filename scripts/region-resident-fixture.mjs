import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';

export const portableActors = {
  focus: 'test:focus',
  camera: 'test:camera',
  mesh: '',
  primitive: 'cube',
};
const version = '2.0.0-alpha.1';
const component = (id, type, data) => ({ id, type, enabled: true, data });
const object = (id, name, order, components, parentId = null) => ({
  id,
  name,
  order,
  components,
  parentId,
  enabled: true,
  visible: true,
});
const transform = (id, y, z, pitch = 0) =>
  component(id, 'core:transform3d', {
    position: { x: 0, y, z },
    rotation: { x: pitch, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
  });
const cube = (id) =>
  component(id, 'render:mesh3d', { primitive: 'cube', mesh: '', material: '' });

export function createRegionSeed(run) {
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(run, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const { root } = manager.createProject({
    parentDirectory: run,
    directoryName: 'seed',
    name: 'Region Residency',
    preset: 'empty-3d',
    initializeGit: false,
  });
  const read = (p) => JSON.parse(fs.readFileSync(join(root, p)));
  const write = (p, value) =>
    fs.writeFileSync(join(root, p), JSON.stringify(value, null, 2) + '\n');
  const m = read('scripts/runtime.json'),
    scene = read(m.scene),
    registry = read(m.registry);
  scene.objects = [
    object(portableActors.focus, 'Traveller', 0, [
      transform('instance:transform3d', 0, 0),
      cube('test:marker'),
    ]),
    object(portableActors.camera, 'Following camera', 1, [
      transform('instance:transform3d', 5, 10, -25),
      component('test:lens', 'render:camera3d', {
        fieldOfView: 60,
        primary: true,
        near: 0.1,
        far: 100,
        projection: 'perspective',
        orthographicHeight: 10,
        clearColor: '#203040',
      }),
    ]),
  ];
  write(m.scene, scene);
  const fields = ['initializations', 'steps', 'restores'].map((name) => ({
    name,
    type: 'number',
    default: 0,
  }));
  registry.components.push({
    type: 'wave:state',
    label: 'Resident lifecycle',
    fields,
  });
  write(m.registry, registry);
  const state = () =>
    component(
      'wave:state',
      'wave:state',
      Object.fromEntries(fields.map(({ name }) => [name, 0])),
    );
  const prefab = 'prefabs/resident.prefab.json';
  write(prefab, {
    schemaVersion: version,
    id: 'prefab:wave',
    name: 'Two-node resident',
    rootObjectIds: ['source:parent'],
    objects: [
      object('source:parent', 'Resident', 0, [
        state(),
        transform('travel:transform', 0, -4),
        cube('travel:mesh'),
      ]),
      object('source:child', 'Child', 1, [state()], 'source:parent'),
    ],
  });
  const keys = {
    'wave-toggle': 'KeyB',
    save: 'KeyS',
    load: 'KeyL',
    proof: 'KeyV',
  };
  const actions = { ...read('input/actions.json'), actions: [] };
  m.input_actions = {};
  for (const [action, key] of Object.entries(keys)) {
    m.input_actions['input:' + action] = 'number';
    actions.actions.push({ id: 'input:' + action, bindings: [key] });
  }
  write('input/actions.json', actions);
  const system = (id, name, writable = [], namespace = null) => ({
    id,
    module: 'travel:module',
    export: name,
    writable,
    object_namespace: namespace,
  });
  Object.assign(m, {
    rendering: { version: 'native-scene-render/1' },
    renderingFeatures: {
      version: 'rendering-features/1',
      tier: 'base',
      fallback: 'reject',
      effects: { automaticExposure: 'off', spatialLighting: 'off' },
    },
    version: 'game-project/10',
    persistence: 'native-persistence-mailbox/1',
    modules: [{ id: 'travel:module', source: 'scripts/region-travel.ts' }],
    systems: [
      system(
        'wave:manager',
        'manager',
        [portableActors.focus, portableActors.camera].map((object) => ({
          object,
          component: 'instance:transform3d',
        })),
        'wave',
      ),
      system('travel:west', 'west'),
      system('travel:east', 'east'),
      system('wave:actor', 'actor'),
      system('travel:slots', 'slots'),
    ],
    prefabs: [prefab],
    behaviors: {
      version: 'native-object-behavior/3',
      templates: ['parent', 'child'].map((role) => ({
        id: 'behavior:' + role,
        system: 'wave:actor',
        prefab: 'prefab:wave',
        object: 'source:' + role,
        state: 'wave:state',
        writable:
          role === 'parent'
            ? ['wave:state', 'travel:transform']
            : ['wave:state'],
      })),
    },
    activity: {
      version: 'native-activity/2',
      focus: portableActors.focus,
      cells: Array.from({ length: 101 }, (_, i) => ({
        id: 'zone:field-' + i,
        min: [i * 200 - 100, -100, -100],
        max: [i * 200 + 100, 100, 100],
      })),
      systems: {
        'travel:west': ['zone:field-0'],
        'travel:east': ['zone:field-100'],
      },
    },
  });
  write('scripts/runtime.json', m);
  fs.copyFileSync(
    new URL('../fixtures/engine/n18/region-travel.ts', import.meta.url),
    join(root, 'scripts/region-travel.ts'),
  );
  return root;
}
