import type { ModelGeometryResult } from '../../studio/contracts/model-geometry.ts';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMeshInstanceProject } from '../engine/mesh-instance-project-fixture.ts';
import { explicitMaterialPlane } from '../engine/material-image-project-fixture.ts';

/** Full 512 static topology; only one object opts into two authored resources. */
export function createStaticResourceLodFixture(parent: string, format: 'obj' | 'glb' = 'obj') {
  const f = createMeshInstanceProject(parent, 'static-resource-lod');
  mkdirSync(join(f.root, 'assets'), { recursive: true });
  const sources = [
    ['near', 'v -1 -1 0\nv 1 -1 0\nv 1 1 0\nv -1 1 0\nf 1 2 3\nf 1 3 4\n'],
    ['far', 'v -1 -1 0\nv 1 -1 0\nv 0 1 0\nf 1 2 3\n'],
  ];
  const resources = sources.map(([name, text]) => {
    const projectPath = 'assets/' + name + '.' + format;
    let bytes = Buffer.from(text!);
    if (format === 'glb') {
      const positions = name === 'near' ? [-1,-1,0,1,-1,0,1,1,0,-1,-1,0,1,1,0,-1,1,0] : [-1,-1,0,1,-1,0,0,1,0];
      const count = positions.length / 3, bounds = { min: [-1,-1,0] as [number,number,number], max: [1,1,0] as [number,number,number] };
      const geometry: ModelGeometryResult = { modelId: 'model:lod-' + name, generatorVersion: 'static-lod-fixture/1', materials: [], triangleCount: count / 3, bounds, meshes: [{ partId: 'part:plane', sourcePartId: 'part:plane', materialId: 'material:plane', positions, normals: Array.from({ length: count }, () => [0,0,1]).flat(), tangents: Array.from({ length: count }, () => [1,0,0,1]).flat(), uvs: Array.from({ length: count }, (_, i) => [(positions[i*3]!+1)/2,(positions[i*3+1]!+1)/2]).flat(), indices: Array.from({ length: count }, (_, i) => i), bounds }] };
      bytes = explicitMaterialPlane(geometry);
    }
    writeFileSync(join(f.root, projectPath), bytes);
    f.files.push(join(f.root, projectPath));
    return { id: 'mesh:lod-' + name, kind: 'mesh', projectPath, sourceHash: createHash('sha256').update(bytes).digest('hex') };
  });
  f.put('assets/resources.json', { version: 'native-resource-catalog/3', resources });
  f.manifest.resource_catalog = 'assets/resources.json';
  f.manifest.builtin_components.push('render:mesh-lod');
  const object = f.scene.objects.find(o => o.id === 'fixture:mesh')!;
  object.components.find(c => c.type === 'core:transform3d')!.data.position = { x: 0, y: 0, z: 0 };
  object.components.find(c => c.type === 'core:transform3d')!.data.scale = { x: 2, y: 2, z: 2 };
  object.components.find(c => c.type === 'render:mesh3d')!.data.mesh = 'mesh:lod-near';
  object.components.push({ id: 'instance:mesh-lod', type: 'render:mesh-lod', enabled: true, data: { version: 'native-static-mesh-lod/1', farMesh: 'mesh:lod-far', distance: 10 } });
  const camera = f.scene.objects.find(o => o.id === 'fixture:camera')!;
  camera.components[0]!.data.position = { x: 0, y: 0, z: 8 };
  camera.components[1]!.data.orthographicHeight = 20;
  f.manifest.systems[0].writable = [object, camera].flatMap(o => o.components.map(c => ({ object: o.id, component: c.id })));
  f.put('scripts/light.ts', `import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
    if(ctx.tick===0){let rejected=0;for(const [field,value] of [['distance',0],['version','native-static-mesh-lod/0'],['farMesh','mesh:missing']] as const){try{ctx.writeField('fixture:mesh','instance:mesh-lod','/'+field,value);}catch(e){if((e as {code:string}).code!=='SDK_SCHEMA_INVALID')throw e;rejected++;}}if(rejected!==3||ctx.readField('fixture:mesh','instance:mesh-lod','/distance')!==10)throw Error('LOD_ADMISSION_MUTATED_STATE');ctx.setState({rejected});}
    if(ctx.tick===1)ctx.writeField('fixture:camera','instance:transform3d','/position/z',10);
    if(ctx.tick===2)ctx.writeField('fixture:camera','instance:transform3d','/position/z',12);
    if(ctx.tick===3)ctx.writeField('fixture:camera','instance:transform3d','/position/z',8);
    if(ctx.tick===4)ctx.writeField('fixture:mesh','instance:mesh-lod','/distance',7);
    if(ctx.tick===5)ctx.setComponentEnabled('fixture:mesh','instance:mesh-lod',false);
    if(ctx.tick===6)ctx.setComponentEnabled('fixture:mesh','instance:mesh-lod',true);
    if(ctx.tick===7)ctx.writeField('fixture:mesh','instance:transform3d','/position/z',2);
  }});`);
  f.put(f.manifest.scene, f.scene);
  f.put('scripts/runtime.json', f.manifest);
  f.files.push(join(f.root, 'assets/resources.json'));
  return f;
}
