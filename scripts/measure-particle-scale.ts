import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {readGlbContainer} from '../studio/model/model-glb-container.ts';
import {readStaticGltfHierarchy} from '../studio/model/model-gltf-hierarchy.ts';
import {readStaticGltfPrimitive} from '../studio/model/model-gltf-primitive.ts';
import {transformModelPoint} from '../studio/model/model-geometry.ts';
import {measureParticleScale} from '../studio/presentation/particle-scale.ts';
const args=process.argv.slice(2),option=(key:string)=>{const i=args.indexOf(key);if(i<0||!args[i+1])throw new Error('Missing '+key);return args[i+1];};
const root=resolve(option('--asset-root')),s=JSON.parse(readFileSync(option('--snapshot'),'utf8')),metersPerUnit=Number(option('--meters-per-unit'));
const cache=new Map();
const rows=s.payload.drawables.filter((d:any)=>d.burst).map((d:any)=>{
 let bounds={min:[-.5,-.5,-.5],max:[.5,.5,.5]};
 if(d.asset){
  const key=d.asset.projectPath+':'+(d.asset.derivedHash??d.asset.sourceHash);
  if(!cache.has(key)){
   const path=resolve(root,d.asset.projectPath),rel=relative(root,path);if(rel.startsWith('..')||isAbsolute(rel)||!path.toLowerCase().endsWith('.glb'))throw new Error('PARTICLE_SCALE_ASSET_INVALID');
   const bytes=readFileSync(path),hash=createHash('sha256').update(bytes).digest('hex');if(hash!==(d.asset.derivedHash??d.asset.sourceHash))throw new Error('PARTICLE_SCALE_RESOURCE_VERSION_MISMATCH');
   const {document,binary}=readGlbContainer(bytes);if(!binary)throw new Error('PARTICLE_SCALE_BINARY_MISSING');
   const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
   for(const node of readStaticGltfHierarchy(document).nodes){if(node.adapterMeshIndex===null)continue;
    for(const primitive of (document.meshes as any[])[node.adapterMeshIndex].primitives){
     const mesh=readStaticGltfPrimitive(document,[binary],primitive,{missingNormals:'generate-flat',dropTangents:true});
     for(let i=0;i<mesh.positions.length;i+=3){const p=transformModelPoint(node.worldMatrix,mesh.positions.slice(i,i+3) as [number,number,number]);for(let k=0;k<3;k++){min[k]=Math.min(min[k],p[k]);max[k]=Math.max(max[k],p[k]);}}
    }
   }cache.set(key,{min,max});
  }bounds=cache.get(key);
 }
 return {id:d.id,asset:d.asset?.id,version:d.particleMedium?.version??null,...measureParticleScale({bounds,worldMatrix:d.worldMatrix,burst:d.burst,medium:d.particleMedium,metersPerUnit})};
});
writeFileSync(option('--output'),JSON.stringify({format:'particle-scale-report/1',tick:s.tick,metersPerUnit,calibration:'Caller supplied scene-to-meter convention; measured geometry and committed transforms, not proof of real-world likeness.',rows},null,2));console.log('PARTICLE_SCALE_MEASURED',rows.length);
