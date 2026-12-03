import {createHash} from 'node:crypto';
import schemas from '../../schemas/native-animation-controller-components.json' with {type:'json'};
import {nativeControllerComponentDefinitions} from '../resource-validation/native-controller-component-definitions.ts';
import type {NativeAnimationSource,NativeOpenCommand,NativeCompiledPhysics} from '../contracts/compiled-project.ts';
import {ProjectError} from '../contracts/project.ts';
const parametersType='animation:parameters';
export const NATIVE_CONTROLLER_COMPONENT_TYPES=[...schemas.components.map(c=>c.type),parametersType];
function fail(message:string):never {throw new ProjectError('NATIVE_CONTROLLER_COMPONENT_INVALID',message);}
function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))fail('Expected controller component record.');return v as Record<string,unknown>;}
function canonical(v:unknown):unknown {return Array.isArray(v)?v.map(canonical):v&&typeof v==='object'
  ?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)])):v;}
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
const keyText=(k: {object?:unknown;component?:unknown})=>JSON.stringify([k.object,k.component]);
/** Install engine definitions and verify cold scene links. Runtime still validates complete programs and states. */
export function installNativeControllerComponents(registry:Record<string,unknown>,source:NativeAnimationSource,
  components:NativeOpenCommand['components'],physics:NativeCompiledPhysics['physics']|undefined){
  if(source.version!=='native-animation-clocks/7'||!Array.isArray(registry.components)
    ||registry.components.some(c=>NATIVE_CONTROLLER_COMPONENT_TYPES.some(type=>type===record(c).type)))fail('Project cannot override engine controller schemas.');
  const all=nativeControllerComponentDefinitions(source);
  const parameters=all.find(c=>c.type===parametersType)!.fields;
  const byKey=new Map(components.map(([k,c])=>[keyText(k),c])),actors=new Map(source.bindings.map(b=>[b.id,b]));
  const seenKeys=new Set(source.bindings.map(b=>keyText(b.key)));
  const sections:[string,string][]=[['events','animation:event-cursor'],['controllers','animation:controller'],['roots','animation:root-state'],['actions','animation:action-state'],['deformations','animation:deformation-parameters']];
  for(const [name,type] of sections){
    const section=record(source[name as keyof NativeAnimationSource]);
    if(!Array.isArray(section.bindings)||section.bindings.length!==actors.size)fail('Controller state actor set differs.');
    const instances=new Set<string>();
    const expected=all.find(c=>c.type===type)!.fields;
    for(const raw of section.bindings){const b=record(raw),key=record(b.key);if(typeof b.instance!=='string')fail('Foreign or duplicate controller state key.');const clock=actors.get(b.instance);
      if(!clock||instances.has(b.instance)||key.object!==clock.key.object||typeof key.component!=='string'||seenKeys.has(keyText(key)))fail('Foreign or duplicate controller state key.');
      instances.add(b.instance);seenKeys.add(keyText(key));
      const value=byKey.get(keyText(key));if(!value||value.enabled===false||value.component_type!==type)fail('Missing or disabled engine state component.');
      verifyFields(value.value,expected);
      if(type!=='animation:deformation-parameters'&&value.value.instanceId!==b.instance)fail('Controller state instance differs.');
      const pin=type==='animation:event-cursor'?['resourceHash',section.definition]:type==='animation:controller'?['definitionHash',section.definition]
        :type==='animation:root-state'||type==='animation:action-state'?['sourceHash',section.definition]:null;
      if(pin&&value.value[String(pin[0])]!==digest(pin[1]))fail('Engine state definition pin differs.');
      if(name==='controllers'){
        const input=record(b.parameters),member=byKey.get(keyText(input));
        if(input.object!==clock.key.object||seenKeys.has(keyText(input))||!member||member.enabled===false||member.component_type!==parametersType)fail('Invalid controller parameter component.');
        seenKeys.add(keyText(input));verifyFields(member.value,parameters);
        for(const field of parameters){
          if(member.value[field.name]!==value.value[field.name])throw new ProjectError(
            'NATIVE_CONTROLLER_COMPONENT_INVALID',
            'Initial controller parameters differ from committed state. Use an SDK parameter write for live changes.',
            {objectId:input.object,componentId:input.component,fieldPath:`/${field.name}`,
              controllerComponentId:key.component,expected:value.value[field.name],actual:member.value[field.name]});
        }
      }
      if(name==='roots'){
        const body=physics?.world.bodies.find(body=>body.id===b.body);
        if(!body||body.motion!=='kinematic'||body.shape.kind!=='capsule'||body.transform.object!==clock.key.object||value.value.bodyId!==body.id)
          fail('Controller root requires the same actor kinematic capsule body.');
      }
      if(name==='deformations'){
        if((value.value.weight as number)<0||(value.value.weight as number)>1||Math.abs(value.value.morphA as number)>1||Math.abs(value.value.morphB as number)>1)
          fail('Deformation scalar bounds.');
      }
    }
    if(components.filter(([,c])=>c.component_type===type).length!==actors.size)fail('Extra engine state component.');
  }
  if(components.filter(([,c])=>c.component_type===parametersType).length!==actors.size)fail('Extra parameter component.');
  return{...registry,components:[...registry.components,...all]};
}
function verifyFields(value:Record<string,unknown>,fields:Array<{name:string;type:string}>){
  if(Object.keys(value).length!==fields.length||fields.some(f=>!Object.hasOwn(value,f.name)||typeof value[f.name]!==f.type
    ||(f.type==='number'&&!Number.isFinite(value[f.name]))))fail('Invalid engine state scalar fields.');
}
