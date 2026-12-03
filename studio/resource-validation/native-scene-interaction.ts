import type {SceneObjectDocument} from '../contracts/scene-documents.ts';
import type {RuntimeAssetReference} from '../contracts/runtime-session-protocol.ts';
import type {MeshVariants,WaterInteraction} from '../contracts/native-scene-interaction.ts';
import {ProjectError} from '../contracts/project.ts';
type ObjectInput=Pick<SceneObjectDocument,'components'>;
const fail=(kind:string):never=>{throw new ProjectError('NATIVE_'+kind+'_INVALID','Expected the versioned static geometry / water interaction contract.');};
export function selectedMeshVariants(object:ObjectInput,resources:ReadonlyMap<string,RuntimeAssetReference>):{binding:MeshVariants;asset:RuntimeAssetReference}|undefined {
  const rows=object.components.filter(c=>c.type==='render:mesh-variants');if(!rows.length)return;
  const meshes=object.components.filter(c=>c.type==='render:mesh3d');
  if(rows.length!==1||meshes.length!==1||object.components.some(c=>c.type==='render:mesh-lod'||c.type==='render:burst3d'||c.type==='render:animation'||c.type.startsWith('animation:')))fail('MESH_VARIANTS');
  const v=rows[0].data,m=meshes[0].data;
  if(Object.keys(v).length!==4||v.version!=='native-mesh-variants/1'||!['base','altered','broken'].includes(String(v.state))||['animation','morph','boneLod','animationLod','constraints','rootMotion'].some(k=>k in m))fail('MESH_VARIANTS');
  const refs=[m.mesh,v.alteredMesh,v.brokenMesh].map(id=>{const r=resources.get(String(id));if(!r||r.kind!=='mesh'||!r.projectPath.toLowerCase().endsWith('.glb'))return fail('MESH_VARIANTS');return r;});
  if(new Set(refs.map(r=>r.id)).size!==3)fail('MESH_VARIANTS');
  return {binding:{version:'native-mesh-variants/1',resources:structuredClone(refs)},asset:refs[rows[0].enabled?['base','altered','broken'].indexOf(String(v.state)):0]};
}
export function parseWaterInteraction(v:Record<string,unknown>):WaterInteraction {
  const bound=(k:string,a:number,b:number,int=false)=>typeof v[k]==='number'&&Number.isFinite(v[k])&&(v[k] as number)>=a&&(v[k] as number)<=b&&(!int||Number.isSafeInteger(v[k]));
  if(Object.keys(v).length!==9||v.version!=='native-water-interaction/1'||!bound('startTick',-1,Number.MAX_SAFE_INTEGER,true)||!bound('durationTicks',1,600,true)||!bound('radius',.05,30)||!bound('speed',0,20)||!bound('strength',0,1)||!bound('foam',0,1)||!bound('surfaceY',-10000,10000)||!bound('maxImpulses',1,4,true))fail('WATER_INTERACTION');
  return structuredClone(v) as WaterInteraction;
}
export function selectedWaterInteraction(object:ObjectInput):WaterInteraction|undefined {
  const rows=object.components.filter(c=>c.type==='render:water-interaction');if(!rows.length)return;
  if(rows.length!==1||object.components.filter(c=>c.type==='render:mesh3d').length!==1)fail('WATER_INTERACTION');
  const v=parseWaterInteraction(rows[0].data);return rows[0].enabled?v:undefined;
}
