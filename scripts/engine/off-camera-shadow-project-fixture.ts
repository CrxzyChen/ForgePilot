import { createDirectionalProject } from './directional-project-fixture.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
/** Caster outside the camera, but its directional shadow reaches the receiver. */
export function createOffCameraShadowProject(
  parent: string,
  name = 'off-camera-shadow',
) {
  const fixture = createDirectionalProject(parent, name);
  mkdirSync(join(fixture.root, 'assets'), { recursive: true });
  fixture.put('assets/resources.json', {
    version: 'native-resource-catalog/3',
    resources: [],
  });
  fixture.files.push(join(fixture.root, 'assets/resources.json'));
  const mesh = fixture.scene.objects.find((o) => o.id === 'fixture:mesh')!,
    camera = fixture.scene.objects.find((o) => o.id === 'fixture:camera')!;
  mesh.components[0]!.data.position = { x: -1.3, y: 0, z: 0.6 };
  mesh.components[0]!.data.scale = { x: 0.2, y: 0.5, z: 0.2 };
  camera.components[1]!.data.orthographicHeight = 1;
  fixture.put(fixture.manifest.scene, fixture.scene);
  fixture.put(
    'scripts/light.ts',
    `import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    if(ctx.tick===1)ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',true);
    if(ctx.tick===2){const object=ctx.readObject('fixture:mesh');ctx.writeObjectState('fixture:mesh',{...object.local,visible:false});}
    if(ctx.tick===3){const object=ctx.readObject('fixture:mesh');ctx.writeObjectState('fixture:mesh',{...object.local,visible:true});}
    if(ctx.tick===4)ctx.writeField('fixture:directional','instance:directional','/shadowEnabled',false);
  }});`,
  );
  return fixture;
}
