import type {SceneObjectDocument} from '../contracts/scene-documents.ts';
import type {NativeParticleMedium} from '../contracts/native-particle-medium.ts';
import {ProjectError} from '../contracts/project.ts';
export const PARTICLE_MEDIUM_TYPE = 'render:particle-medium';
export function selectedParticleMedium(object: Pick<SceneObjectDocument,'components'>): NativeParticleMedium | undefined {
  const rows=object.components.filter(c=>c.type===PARTICLE_MEDIUM_TYPE);
  const bursts=object.components.filter(c=>c.type==='render:burst3d');
  const meshes=object.components.filter(c=>c.type==='render:mesh3d');
  const fail=():never=>{throw new ProjectError('NATIVE_PARTICLE_MEDIUM_INVALID','Particle medium /1 requires one unlit sprite burst, its mesh and bounded world-unit settings.');};
  if(rows.length>1 || (rows.length && (bursts.length!==1 || meshes.length!==1))) fail();
  for(const row of rows){
    const v=row.data,b=bursts[0].data;
    const bounded=(key:string,lo:number,hi:number)=>typeof v[key]==='number' && Number.isFinite(v[key]) && (v[key] as number)>=lo && (v[key] as number)<=hi;
    if(Object.keys(v).length!==5 || v.version!=='native-particle-medium/1' || !bounded('softDistance',0,10) || !bounded('density',.01,4) || !bounded('scattering',-.5,.6) || !['unlit','smoke'].includes(v.lighting as string) || b.lighting!=='unlit' || !['alpha','additive'].includes(b.surface as string) || (v.lighting==='smoke' && b.surface!=='alpha')) fail();
    if(row.enabled) return structuredClone(v) as NativeParticleMedium;
  }
}
