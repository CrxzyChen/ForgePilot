import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import contract from '../../docs/design/R11-RUNTIME-CONTRACT.json' with { type: 'json' };

/** Ordinary installed Game SDK fixture; only authoritative project files are generated. */
export function createRuntimeFixture(parent: string, name = 'neutral-runtime') {
  mkdirSync(parent, { recursive: true });
  const manager = new ProjectManager({
    templateRoot: resolve('templates'),
    storageDirectory: join(parent, 'settings'),
    engineVersion: '0.4.0-preview.1',
  });
  const project = manager.createProject({
    parentDirectory: parent,
    directoryName: name,
    name: 'Neutral runtime',
    preset: 'empty',
    initializeGit: false,
  });
  manager.closeProject();
  const root = project.root;
  const write = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value, null, 2) + '\n');
  const stateFields = ['n', 'input', 'random', 'events'].map((name) => ({
    name,
    type: 'number',
    default: 0,
  }));
  const largeFields = Array.from({ length: 128 }, (_, i) => ({
    name: `f${i}`,
    type: 'number',
    default: i,
  }));
  const objects = Array.from({ length: contract.fixture.objects }, (_, i) => ({
    id: `fixture:object-${String(i).padStart(3, '0')}`,
    name: `Object ${i}`,
    enabled: true,
    parentId: null,
    order: i,
    components: [
      {
        id: 'instance:state',
        type: `fixture:group-${Math.floor(i / 32)}`,
        enabled: true,
        data: { n: 0, input: 0, random: 0, events: 0 },
      },
      {
        id: 'instance:aux-a',
        type: 'fixture:aux',
        enabled: true,
        data: { n: i },
      },
      {
        id: 'instance:aux-b',
        type: 'fixture:aux',
        enabled: true,
        data: { n: i },
      },
      {
        id: 'instance:large',
        type: 'fixture:large',
        enabled: true,
        data: Object.fromEntries(largeFields.map((f) => [f.name, f.default])),
      },
    ],
  }));
  write('scenes/main.game.json', {
    schemaVersion: '2.0.0-alpha.1',
    id: 'fixture:scene/runtime',
    name: 'Neutral runtime',
    space: 'mixed',
    objects,
  });
  write('capabilities/components.json', {
    schemaVersion: '2.0.0-alpha.1',
    components: [
      ...Array.from({ length: 16 }, (_, i) => ({
        type: `fixture:group-${i}`,
        label: `Group ${i}`,
        fields: stateFields,
      })),
      {
        type: 'fixture:aux',
        label: 'Auxiliary',
        fields: [{ name: 'n', type: 'number', default: 0 }],
      },
      { type: 'fixture:large', label: 'Large', fields: largeFields },
    ],
  });
  const modules = Array.from({ length: 16 }, (_, i) => ({
    id: `fixture:module-${i}`,
    source: `scripts/group-${i}.ts`,
  }));
  for (let group = 0; group < 16; group++)
    writeFileSync(
      join(root, modules[group]!.source),
      `import { defineSystem } from '@aigame/sdk';
let local = 0;
export const update = defineSystem({
  onEvent(event, ctx) {
    const state = ctx.getState() || {};
    ctx.setState({updates: state.updates || 0, events: (state.events || 0) + 1});
  },
  onFixedUpdate(ctx) {
    if (local++ !== 0) throw Error('module local leaked across Tick');
    const page = ctx.queryComponents('fixture:group-${group}', null, 256);
    if (page.keys.length !== 32 || page.next !== null) throw Error('indexed membership mismatch');
    const values = ctx.readBatch(page.keys.map(key => ({...key, pointer: '/n'})));
    const input = ctx.readInput('fixture:action') || 0;
    const random = ctx.randomU32();
    const state = ctx.getState() || {};
    const writes = page.keys.flatMap((key, i) => {
      if (values[i] !== ctx.tick) throw Error('batch read/tick mismatch');
      return [
        {...key, pointer: '/n', value: values[i] + 1},
        {...key, pointer: '/input', value: input},
        {...key, pointer: '/random', value: random},
        {...key, pointer: '/events', value: state.events || 0},
      ];
    });
    // Preserve all 128 updates; obey the aggregate 64KiB charge as well as entry count.
    for (let start = 0; start < writes.length; start += 64) ctx.writeBatch(writes.slice(start, start + 64));
    if (ctx.readField(page.keys[0].object, 'instance:large', '/f127') !== 127) throw Error('large field mismatch');
    ctx.setState({updates: (state.updates || 0) + 1, events: state.events || 0});
    if (ctx.tick % 60 === 0) ctx.emit('fixture:signal', {group: ${group}, tick: ctx.tick});
  },
});
`,
    );
  const manifest = JSON.parse(
    readFileSync(join(root, 'scripts/runtime.json'), 'utf8'),
  );
  Object.assign(manifest, {
    version: 'game-project/8',
    builtin_components: [],
    prefabs: [],
    modules,
    systems: modules.map((module, group) => ({
      id: `fixture:system-${group}`,
      module: module.id,
      export: 'update',
      object_namespace: null,
      writable: objects
        .slice(group * 32, (group + 1) * 32)
        .map((o) => ({ object: o.id, component: 'instance:state' })),
    })),
    input_actions: { 'fixture:action': 'number' },
    seed: contract.fixture.seed,
  });
  write('scripts/runtime.json', manifest);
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
  return {
    root,
    frames,
    files: [
      'project.aigame.json',
      'scenes/main.game.json',
      'capabilities/components.json',
      'scripts/runtime.json',
      ...modules.map((m) => m.source),
    ].map((path) => join(root, path)),
  };
}
