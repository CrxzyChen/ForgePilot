import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Frozen 512-object, 256-active ordinary SDK workload. */
export function createNativeAccessFixture(project: string) {
  for (const path of ['scripts', 'scenes', 'capabilities'])
    mkdirSync(join(project, path), { recursive: true });
  const objects = Array.from({ length: 512 }, (_, i) => ({
    id: `fixture:object-${i}`,
    name: `Object ${i}`,
    enabled: true,
    parentId: null,
    order: i,
    components: [
      {
        id: `instance:state-${i}`,
        type: 'fixture:state',
        enabled: true,
        data: {
          value: i,
          updates: 0,
          sample: { x: 1, y: 2, z: 3 },
          label: 'neutral',
          enabled: true,
        },
      },
    ],
  }));
  const files: Record<string, unknown> = {
    'scenes/main.game.json': {
      schemaVersion: '2.0.0-alpha.1',
      id: 'fixture:scene',
      name: 'Native SDK work',
      space: '2d',
      objects,
    },
    'capabilities/components.json': {
      schemaVersion: '2.0.0-alpha.1',
      components: [
        {
          type: 'fixture:state',
          label: 'State',
          fields: [
            { name: 'value', type: 'number', default: 0 },
            { name: 'updates', type: 'number', default: 0 },
            { name: 'sample', type: 'vec3', default: { x: 1, y: 2, z: 3 } },
            { name: 'label', type: 'string', default: 'neutral' },
            { name: 'enabled', type: 'boolean', default: true },
          ],
        },
      ],
    },
    'scripts/runtime.json': {
      version: 'game-project/5',
      builtin_components: [],
      prefabs: [],
      scene: 'scenes/main.game.json',
      registry: 'capabilities/components.json',
      seed: 7,
      input_actions: {},
      modules: [{ id: 'fixture:module', source: 'scripts/work.ts' }],
      systems: [
        {
          id: 'fixture:work',
          module: 'fixture:module',
          export: 'update',
          object_namespace: null,
          writable: objects
            .slice(0, 256)
            .map((o) => ({ object: o.id, component: o.components[0]!.id })),
        },
      ],
    },
  };
  for (const [path, value] of Object.entries(files))
    writeFileSync(join(project, path), JSON.stringify(value));
  writeFileSync(
    join(project, 'scripts/work.ts'),
    `export const update = { onFixedUpdate(ctx) {
  for (let i=0;i<256;i++) {
    const object='fixture:object-'+i, component='instance:state-'+i;
    let state;
    for(let read=0;read<8;read++) {
      state=ctx.readField(object,component,'');
      if(state.updates!==ctx.tick || state.sample.z!==3 || state.label!=='neutral')throw Error('incorrect read');
    }
    ctx.writeField(object,component,'/updates',state.updates+1);
  }
}};`,
  );

  return [...Object.keys(files), 'scripts/work.ts'];
}
