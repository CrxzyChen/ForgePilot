import { WEATHER_DESCRIPTOR } from '../contracts/native-weather.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
/** Source admission is separate from native execution and GPU delivery. */
export function selectedWeather(object: Pick<SceneObjectDocument,'components'>): boolean {
  const rows=object.components.filter(c=>c.type===WEATHER_DESCRIPTOR.type);
  const owners=object.components.filter(c=>c.type==='render:day-night');
  const fail=():never=>{throw new ProjectError('NATIVE_WEATHER_INVALID','Exact bounded weather settings require the same enabled day/night owner.');};
  if(rows.length>1||(rows.length&&owners.length!==1))fail();
  for(const row of rows){
    if(Object.keys(row.data).length!==WEATHER_DESCRIPTOR.fields.length)fail();
    for(const field of WEATHER_DESCRIPTOR.fields){
      const v=row.data[field.name];
      if(field.type==='string') {if(!(field.constraints as {enum:string[]}).enum.includes(v as string))fail();}
      else {const b=field.constraints as {minimum:number;maximum:number};if(typeof v!=='number'||!Number.isFinite(v)||v<b.minimum||v>b.maximum)fail();}
    }
    for(const key of ['periodTicks','anchorTick','seed','dropCount'])if(!Number.isSafeInteger(row.data[key]))fail();
    if((row.data.startPhase as number)>=1||(row.enabled&&!owners[0].enabled))fail();
  }
  return rows.some(c=>c.enabled);
}
