import schemas from '../../schemas/native-animation-controller-components.json' with {type:'json'};
import {ProjectError} from '../contracts/project.ts';
export function nativeControllerComponentDefinitions(value:unknown){
 const fail=():never=>{throw new ProjectError('NATIVE_CONTROLLER_COMPONENT_INVALID','Invalid controller parameter definition or aliases.');};
 const record=(raw:unknown):Record<string,unknown>=>{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return fail();
  return raw as Record<string,unknown>;
 };
 const source=record(value),controller=record(source.controllers),definition=record(controller.definition),aliases=record(controller.aliases);
 const rows=definition.parameters;
 if(source.version!=='native-animation-clocks/7'||!Array.isArray(rows)||rows.length>8||Object.keys(aliases).length!==rows.length||new Set(Object.values(aliases)).size!==Object.keys(aliases).length||Object.values(aliases).some(v=>typeof v!=='string'||!/^[a-z][a-zA-Z0-9_]{0,47}$/u.test(v)))return fail();
 const parameters=rows.map((raw:unknown)=>{
  const p=record(raw);
  if(typeof p.id!=='string'||!Object.hasOwn(aliases,p.id)||typeof p.default!=='number'||!Number.isFinite(p.default))return fail();
  return{name:'p_'+aliases[p.id],type:'number',default:p.default};
 });
 if(new Set(parameters.map(p=>p.name)).size!==parameters.length)fail();
 const installed=structuredClone(schemas.components),state=installed.find(c=>c.type==='animation:controller')!;
 state.fields.push(...parameters);
 return [...installed,{type:'animation:parameters',label:'Controller parameters',fields:parameters}];
}
