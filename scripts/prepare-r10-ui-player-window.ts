import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
const out = resolve(process.argv[2]!);
mkdirSync(out, { recursive: true });
const root = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: 'test',
}).createProject({
  parentDirectory: out,
  directoryName: 'source',
  name: 'R10 UI window',
  preset: 'empty-2d',
  initializeGit: false,
}).root;
cpSync('fixtures/r10/native-render-2d', root, { recursive: true });
cpSync('tests/fixtures/r10-ui-source/menu.ui.json', join(root, 'menu.ui.json'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const manifest = JSON.parse(
  readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
);
manifest.ui = { version: 'native-ui-catalog/3', source: 'ui-catalog.json' };
put('scripts/runtime.json', manifest);
put('ui-catalog.json', {
  version: 'native-ui-catalog/3',
  entry: 'ui:menu',
  documents: [
    {
      id: 'ui:menu',
      source: 'menu.ui.json',
      bindings: [{ node: 'menu:start', action: 'input:move' }],
    },
  ],
});
put('input/actions.json', {
  actions: [{ id: 'input:move', bindings: ['KeyW'] }],
});
writeFileSync(
  join(root, 'scripts/movement.ts'),
  `export const movement={onFixedUpdate(ctx){const key={object:'fixture:actor',component:'instance:transform',pointer:'/position/x'};const [x]=ctx.readBatch([key]);const n=ctx.inputEvents().filter(e=>e.action==='input:move'&&e.value===1).length;ctx.writeBatch([{...key,value:x+n}]);}};`,
);
if (process.argv.includes('--scenes')) {
  manifest.persistence = 'native-persistence-mailbox/2';
  put('scripts/runtime.json', manifest);
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
  scene.id = 'fixture:second';
  put('scenes/second.game.json', scene);
  put('scripts/second.json', {
    ...manifest,
    scene: 'scenes/second.game.json',
    modules: [{ id: 'fixture:movement', source: 'scripts/second.ts' }],
    ui: { version: 'native-ui-catalog/3', source: 'second-ui-catalog.json' },
  });
  put('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:second': { manifest: 'scripts/second.json' },
      'fixture:entry': { manifest: 'scripts/runtime.json' },
    },
  });
  const ui = readFileSync(join(root, 'menu.ui.json'), 'utf8').replaceAll(
    '原生界面 · 中文菜单',
    '第二场景 · 恢复后的菜单',
  );
  writeFileSync(join(root, 'second.ui.json'), ui);
  put('second-ui-catalog.json', {
    version: 'native-ui-catalog/3',
    entry: 'ui:second',
    documents: [
      {
        id: 'ui:second',
        source: 'second.ui.json',
        bindings: [{ node: 'menu:start', action: 'input:move' }],
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/movement.ts'),
    `export const movement={onFixedUpdate(ctx){if(ctx.inputEvents().some(e=>e.action==='input:move'&&e.value===1))ctx.requestScene('fixture:second');}};`,
  );
  writeFileSync(
    join(root, 'scripts/second.ts'),
    `export const movement={onFixedUpdate(ctx){}};`,
  );
}
if (process.argv.includes('--list')) {
  cpSync(
    'tests/fixtures/r10-ui-source/list.ui.json',
    join(root, 'list.ui.json'),
  );
  manifest.input_actions['input:last'] = 'number';
  put('scripts/runtime.json', manifest);
  put('ui-catalog.json', {
    version: 'native-ui-catalog/3',
    entry: 'ui:list',
    documents: [
      {
        id: 'ui:list',
        source: 'list.ui.json',
        bindings: Array.from({ length: 100 }, (_, i) => ({
          node: `row:${i}`,
          action: i === 99 ? 'input:last' : 'input:move',
        })),
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/movement.ts'),
    `export const movement={onFixedUpdate(ctx){const key={object:'fixture:actor',component:'instance:transform',pointer:'/position/x'};const [x]=ctx.readBatch([key]);let n=0;for(const e of ctx.inputEvents()){if(e.value===1)n+=e.action==='input:last'?100:e.action==='input:move'?1:0;}ctx.writeBatch([{...key,value:x+n}]);}};`,
  );
}
if (
  process.argv.includes('--state') ||
  process.argv.includes('--state-save') ||
  process.argv.includes('--state-save-scenes')
) {
  manifest.version = 'game-project/5';
  manifest.builtin_components = [
    'core:transform2d',
    'render:shape2d',
    'render:camera2d',
  ];
  manifest.prefabs = [];
  put(manifest.registry, { schemaVersion: '2.0.0-alpha.1', components: [] });
  manifest.ui = { version: 'native-ui-catalog/4', source: 'ui-catalog.json' };
  const key = { object: 'fixture:actor', component: 'instance:ui' };
  manifest.systems[0].writable.push(key);
  put('scripts/runtime.json', manifest);
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
  for (const object of scene.objects) {
    for (const component of object.components) {
      if (component.type === 'render:shape2d')
        component.data.shape = 'rectangle';
    }
  }
  scene.objects
    .find((object: { id: string }) => object.id === key.object)
    .components.push({
      id: key.component,
      type: 'ui:state',
      enabled: true,
      data: {
        schemaVersion: 'native-ui-state/1',
        text: 'Player · 初始界面',
        visible: true,
        enabled: true,
      },
    });
  put(manifest.scene, scene);
  put('ui-catalog.json', {
    version: 'native-ui-catalog/4',
    entry: 'ui:menu',
    documents: [
      {
        id: 'ui:menu',
        source: 'menu.ui.json',
        bindings: [{ node: 'menu:start', action: 'input:move' }],
        stateBindings: [{ node: 'menu:title', key, maxTextBytes: 128 }],
      },
    ],
  });
  writeFileSync(
    join(root, 'scripts/movement.ts'),
    `export const movement={onFixedUpdate(ctx){if(ctx.tick<2)ctx.writeField('fixture:actor','instance:ui','/text','Player · 脚本状态 '+ctx.tick);const key={object:'fixture:actor',component:'instance:transform',pointer:'/position/x'};const [x]=ctx.readBatch([key]);const n=ctx.inputEvents().filter(e=>e.action==='input:move'&&e.value===1).length;ctx.writeBatch([{...key,value:x+n}]);}};`,
  );
}
if (process.argv.includes('--state-save')) {
  manifest.persistence = 'native-persistence-mailbox/1';
  put('scripts/runtime.json', manifest);
  cpSync(
    'fixtures/r10/native-ui-persistence/game.ts',
    join(root, 'scripts/movement.ts'),
  );
}
if (process.argv.includes('--state-save-scenes')) {
  manifest.persistence = 'native-persistence-mailbox/2';
  put('scripts/runtime.json', manifest);
  cpSync(
    'fixtures/r10/native-ui-persistence/scene-entry.ts',
    join(root, 'scripts/movement.ts'),
  );
  cpSync(
    'fixtures/r10/native-ui-persistence/scene-target.ts',
    join(root, 'scripts/second.ts'),
  );
  const scene = JSON.parse(readFileSync(join(root, manifest.scene), 'utf8'));
  scene.id = 'fixture:second';
  const state = scene.objects
    .find((object: { id: string }) => object.id === 'fixture:actor')
    .components.find(
      (component: { type: string }) => component.type === 'ui:state',
    );
  state.id = 'instance:second-ui';
  state.data.text = '第二场景 · 初始';
  put('scenes/second.game.json', scene);
  const second = structuredClone(manifest);
  second.scene = 'scenes/second.game.json';
  second.modules[0].source = 'scripts/second.ts';
  second.systems[0].writable = second.systems[0].writable.map(
    (key: { object: string; component: string }) =>
      key.component === 'instance:ui'
        ? { ...key, component: 'instance:second-ui' }
        : key,
  );
  second.input_actions = { 'input:next': 'number' };
  second.ui = {
    version: 'native-ui-catalog/4',
    source: 'second-ui-catalog.json',
  };
  put('scripts/second.json', second);
  const document = JSON.parse(readFileSync(join(root, 'menu.ui.json'), 'utf8'));
  document.nodes.find((node: { id: string }) => node.id === 'menu:title').id =
    'second:title';
  put('second.ui.json', document);
  put('second-ui-catalog.json', {
    version: 'native-ui-catalog/4',
    entry: 'ui:second',
    documents: [
      {
        id: 'ui:second',
        source: 'second.ui.json',
        bindings: [{ node: 'menu:start', action: 'input:next' }],
        stateBindings: [
          {
            node: 'second:title',
            key: { object: 'fixture:actor', component: 'instance:second-ui' },
            maxTextBytes: 128,
          },
        ],
      },
    ],
  });
  put('scripts/scenes.json', {
    version: 'native-scene-catalog/1',
    scenes: {
      'fixture:entry': { manifest: 'scripts/runtime.json' },
      'fixture:second': { manifest: 'scripts/second.json' },
    },
  });
}
const built = prepareNativePlayerPackage(
  root,
  { id: 'fixture:ui-window', name: 'R10 UI window', version: '1' },
  manifest.scene,
  'test',
);
writeFileSync(join(out, 'player-package.json'), JSON.stringify(built.payload));
console.log(JSON.stringify({ out, root }));
