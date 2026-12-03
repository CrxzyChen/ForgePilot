import { createMeshInstanceProject } from './mesh-instance-project-fixture.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
/** Fresh512 objects with camera revisits; all geometry remains present. */
export function createVisibilityProject(
  parent: string,
  name = 'visibility-source',
) {
  const fixture = createMeshInstanceProject(parent, name);
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  fixture.put('assets/resources.json', {
    version: 'native-resource-catalog/3',
    resources: [],
  });
  fixture.files.push(join(fixture.root, 'assets/resources.json'));
  const camera = fixture.scene.objects.find((o) => o.id === 'fixture:camera')!;
  camera.components[1]!.data.orthographicHeight = 3;
  fixture.manifest.systems[0]!.writable = fixture.scene.objects.flatMap((o) =>
    o.components.map((c) => ({ object: o.id, component: c.id })),
  );
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put('scripts/runtime.json', fixture.manifest);
  fixture.put(
    'scripts/light.ts',
    `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    if(ctx.tick===1)ctx.writeField('fixture:camera','instance:camera3d','/orthographicHeight',30);
    if(ctx.tick===2)ctx.writeField('fixture:camera','instance:camera3d','/orthographicHeight',3);
    if(ctx.tick===3)ctx.writeField('fixture:camera','instance:transform3d','/position/x',8);
    if(ctx.tick===4)ctx.writeField('fixture:camera','instance:transform3d','/position/x',0);
    if(ctx.tick===5)ctx.writeField('fixture:camera','instance:camera3d','/projection','perspective');
    if(ctx.tick===6)ctx.writeField('fixture:camera','instance:camera3d','/projection','orthographic');
  }});`,
  );
  return fixture;
}
