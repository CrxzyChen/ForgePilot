/** Embedded in Studio/MCP bundles; no source checkout, templates or npm recipes. */
export function installedComponentTestFixture(): Record<string, string> {
  const objects = ['actor', 'guard'].map((name, index) => ({
    id: `fixture:${name}`,
    name,
    enabled: true,
    parentId: null,
    order: index,
    components: [
      {
        id: 'instance:state',
        type: 'fixture:state',
        enabled: true,
        data: { value: index ? 41 : 0 },
      },
    ],
  }));
  const files = {
    'scenes/main.game.json': {
      schemaVersion: '2.0.0-alpha.1',
      id: 'fixture:scene',
      name: 'Installed component test',
      space: '2d',
      objects,
    },
    'capabilities/components.json': {
      schemaVersion: '2.0.0-alpha.1',
      components: [
        {
          type: 'fixture:state',
          label: 'State',
          fields: [{ name: 'value', type: 'number', default: 0 }],
        },
      ],
    },
    'scripts/runtime.json': {
      version: 'game-project/5',
      builtin_components: [],
      prefabs: [],
      seed: 7,
      input_actions: {},
      scene: 'scenes/main.game.json',
      registry: 'capabilities/components.json',
      modules: [{ id: 'fixture:module', source: 'scripts/verify.ts' }],
      systems: [
        {
          id: 'fixture:system',
          module: 'fixture:module',
          export: 'verify',
          object_namespace: null,
          writable: [{ object: 'fixture:actor', component: 'instance:state' }],
        },
      ],
    },
  };
  return {
    ...Object.fromEntries(
      Object.entries(files).map(([path, data]) => [path, JSON.stringify(data)]),
    ),
    'scripts/verify.ts': `export const verify = { onFixedUpdate(ctx) {
      const object='fixture:actor', component='instance:state';
      const before=ctx.readField(object,component,'/value');
      const copy=ctx.readField(object,component,'');
      try { copy.value=999; } catch {}
      if(ctx.readField(object,component,'/value')!==before) throw Error('read escaped isolation');
      ctx.writeField(object,component,'/value',before+1);
      if(ctx.readField(object,component,'/value')!==before+1) throw Error('field write visibility');
      const key={object,component,pointer:'/value'};
      if(ctx.readBatch([key])[0]!==before+1) throw Error('batch read');
      ctx.writeBatch([{...key,value:before+2}]);
      if(ctx.readField(object,component,'/value')!==before+2) throw Error('batch write visibility');
      let schemaRejected=false, permissionRejected=false;
      try { ctx.writeField(object,component,'/value','invalid'); } catch {schemaRejected=true;}
      try { ctx.writeField('fixture:guard',component,'/value',999); } catch {permissionRejected=true;}
      if(!schemaRejected || !permissionRejected) throw Error('invalid write was accepted');
      if(ctx.readField(object,component,'/value')!==before+2) throw Error('invalid write changed state');
    }};`,
  };
}
