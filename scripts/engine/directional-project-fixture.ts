import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPointLightProject } from './point-light-project-fixture.ts';
import { nativeBuiltinComponents } from '../../studio/compiler/native-project-contract.ts';

/** Fresh eight-object source: hierarchy root also forms the shadow receiver. */
export function createDirectionalProject(
  parent: string,
  name = 'directional-source',
) {
  const fixture = createPointLightProject(parent, name);
  fixture.manifest.builtin_components.push('render:directional-light');
  const descriptors = nativeBuiltinComponents(
    fixture.manifest.builtin_components,
    'game-project/9',
  );
  const component = (type: string, id: string) => ({
    id,
    type,
    enabled: true,
    data: Object.fromEntries(
      descriptors
        .find((d) => d.type === type)!
        .fields.map((f) => [f.name, structuredClone(f.default)]),
    ),
  });
  const root = fixture.scene.objects[0]!;
  root.components[0]!.data.position = { x: 0, y: 0, z: -0.2 };
  root.components[0]!.data.scale = { x: 2.5, y: 2.5, z: 0.1 };
  root.components.push(
    component('render:mesh3d', 'instance:mesh3d'),
    component('render:material', 'instance:material'),
  );
  root.components[2]!.data.color = '#ffffff';
  const mesh = fixture.scene.objects.find((o) => o.id === 'fixture:mesh')!;
  mesh.components[0]!.data.position = { x: -0.4, y: 0, z: 0.6 };
  mesh.components[0]!.data.scale = { x: 0.4, y: 0.8, z: 0.2 };
  for (const point of fixture.scene.objects.filter((o) =>
    o.id.startsWith('fixture:point'),
  )) {
    point.parentId = null;
    point.components[0]!.data.position = { x: 30, y: 0, z: 4 };
    point.components[1]!.data.intensity = 0;
    point.components[1]!.data.radius = 1;
  }
  const camera = fixture.scene.objects.find((o) => o.id === 'fixture:camera')!;
  camera.components[1]!.data.projection = 'orthographic';
  camera.components[1]!.data.orthographicHeight = 3;
  const light = structuredClone(mesh);
  light.id = 'fixture:directional';
  light.name = 'Directional';
  light.order = 7;
  light.components = [
    component('core:transform3d', 'instance:transform3d'),
    component('render:directional-light', 'instance:directional'),
  ];
  light.components[1]!.data.direction = { x: 1, y: 0, z: -1 };
  fixture.scene.objects.push(light);
  fixture.manifest.systems[0]!.writable = fixture.scene.objects.flatMap((o) =>
    o.components.map((c) => ({ object: o.id, component: c.id })),
  );
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  fixture.put(
    'scripts/light.ts',
    `import {defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    if(ctx.tick===1)ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',true);
    if(ctx.tick===2)ctx.writeField('fixture:directional','instance:directional','/intensity',0);
    if(ctx.tick===3)ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',false);
    if(ctx.tick===4){ctx.writeField('fixture:directional','instance:directional','/intensity',1);ctx.writeField('fixture:directional','instance:directional','/direction/y',-.5);}
    if(ctx.tick===5){ctx.writeField('fixture:point0','instance:point-light','/intensity',4);ctx.writeField('fixture:point0','instance:point-light','/radius',20);ctx.writeField('fixture:point0','instance:transform3d','/position/x',0);}
    if(ctx.tick===6)ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',true);
    if(ctx.tick===7){try{ctx.writeField('fixture:directional','instance:directional','/direction',{x:0,y:0,z:0});}catch(e){if((e as {code:string}).code==='SDK_SCHEMA_INVALID'){ctx.setState({zeroRejected:true});return;}throw e;}throw Error('zero vector admitted');}
    if(ctx.tick===8)ctx.setComponentEnabled('fixture:directional','instance:directional',false);
    if(ctx.tick===9)ctx.setComponentEnabled('fixture:directional','instance:directional',true);
    if(ctx.tick===10)ctx.writeField('fixture:directional','instance:directional','/color','#00ff00');
  }});`,
  );
  // Read the actual written source so callers can bind the artifact independently.
  return {
    ...fixture,
    source: readFileSync(join(fixture.root, 'scripts/light.ts'), 'utf8'),
  };
}
