import type {SceneObjectDocument} from '../contracts/scene-documents.ts';
import type {TerrainSurface} from '../contracts/native-terrain.ts';
import {ProjectError} from '../contracts/project.ts';
const fail=():never=>{throw new ProjectError('TERRAIN_SURFACE_INVALID','Bounded fixed terrain surface /1 required.');};
export function parseTerrain(v:Record<string,unknown>):TerrainSurface {
  const bounded=(k:string,a:number,b:number,int=false)=>typeof v[k]==='number'&&Number.isFinite(v[k])&&(v[k] as number)>=a&&(v[k] as number)<=b&&(!int||Number.isSafeInteger(v[k]));
  if(Object.keys(v).length!==12||v.version!=='native-terrain/1'||!bounded('revision',0,Number.MAX_SAFE_INTEGER,true)
    ||!bounded('width',1,512)||!bounded('depth',1,512)||!bounded('columns',2,128,true)||!bounded('rows',2,128,true)
    ||(v.columns as number)*(v.rows as number)>16384||!['h00','h10','h01','h11'].every(k=>bounded(k,-100,100))
    ||!bounded('uvScale',.1,100)||typeof v.depressions!=='string'||v.depressions.length>8192)fail();
  let rows:unknown;try{rows=JSON.parse(v.depressions as string);}catch{fail();}
  if(!Array.isArray(rows)||rows.length>16||rows.some(p=>!Array.isArray(p)||p.length!==6||p.some(x=>typeof x!=='number'||!Number.isFinite(x))
    ||Math.abs(p[0])>1024||Math.abs(p[1])>1024||p[2]<1||p[2]>32||p[3]<1||p[3]>32||p[4]<0||p[4]>8||p[5]<0||p[5]>2))fail();
  return structuredClone(v) as TerrainSurface;
}
export function selectedTerrain(object:SceneObjectDocument):{surface:TerrainSurface;component:{object:string;component:string}}|undefined {
  const rows=object.components.filter(c=>c.type==='terrain:surface');if(!rows.length)return;
  const meshes=object.components.filter(c=>c.type==='render:mesh3d'),colliders=object.components.filter(c=>c.type==='physics:collider3d');
  const transforms=object.components.filter(c=>c.type==='core:transform3d');
  if(rows.length!==1||!rows[0]!.enabled||!object.enabled||object.parentId!==null||meshes.length!==1
    ||!meshes[0]!.enabled||!colliders[0]?.enabled||!transforms[0]?.enabled
    ||typeof meshes[0]!.data.mesh!=='string'||meshes[0]!.data.mesh==='cube'||colliders.length!==1||colliders[0]!.data.shape!=='heightfield'||transforms.length!==1
    ||object.components.some(c=>c.type.startsWith('animation:')||['render:mesh-lod','render:mesh-variants','render:burst3d','render:water-interaction'].includes(c.type)))fail();
  const t=transforms[0]!.data;
  if(!['x','y','z'].every(k=>(t.rotation as Record<string,unknown>)?.[k]===0&&(t.scale as Record<string,unknown>)?.[k]===1))fail();
  return {surface:parseTerrain(rows[0]!.data),component:{object:object.id,component:rows[0]!.id}};
}
