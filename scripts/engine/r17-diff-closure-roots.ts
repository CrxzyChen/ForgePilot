// Private diagnostic only. No getter calls or production registry mutations.
// @ts-expect-error Installed standalone service has no declaration.
import {StandaloneServices} from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices';
// @ts-expect-error Installed observable facade has no declaration.
import {ObservableCodeEditor} from 'monaco-editor/esm/vs/editor/browser/observableCodeEditor';
// @ts-expect-error Installed command registry has no declaration.
import {CommandsRegistry} from 'monaco-editor/esm/vs/platform/commands/common/commands';
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
const frontiers:{path:string;weak:WeakRef<object>}[]=[];
export function closureFrontier(index:number){return frontiers[index]?.weak.deref();}
export function matchRootTarget(value:object){return targets.find(t=>t.weak.deref()===value)?.id??null;}
export function prepareClosures(){inspectOwnerRoots();return frontiers.map((f,index)=>({index,path:f.path}));}
const targets:{id:string;weak:WeakRef<monaco.editor.IDiffEditor>}[]=[];
export function recordRootTargets(){for(const editor of monaco.editor.getDiffEditors()){const id=editor.getId();if(!targets.some(t=>t.id===id))targets.push({id,weak:new WeakRef(editor)});}if(targets.length>44)throw Error('Target capacity');}
export function inspectOwnerRoots(){
 frontiers.length=0;
 const targetMap=new Map<object,string>();for(const t of targets){const value=t.weak.deref();if(value)targetMap.set(value,t.id);}
 const queue:{value:object;path:string;depth:number}[]=[],seen=new Set<object>(),paths:{id:string;path:string}[]=[],collections:{path:string;size:number;kind:string}[]=[];
 let edges=0,opaque=0,accessors=0,depthLimited=0,errors=0,truncated=false;
 const offer=(value:unknown,path:string,depth:number)=>{
  if((typeof value!=='object'||value===null)&&typeof value!=='function')return;
  edges++;if(edges>100000){truncated=true;return;}
  const object=value as object,id=targetMap.get(object);if(id){paths.push({id,path});return;}
  if(seen.has(object))return;seen.add(object);
  if(typeof value==='function'){if(frontiers.length>=1200)throw Error('Closure frontier capacity');frontiers.push({path,weak:new WeakRef(value)});}
  if(typeof value==='function'||value instanceof Node||value===window||value instanceof WeakRef||value instanceof WeakMap||value instanceof WeakSet){opaque++;return;}
  if(depth>20){depthLimited++;return;}
  if(queue.length>=20000){truncated=true;return;}
  queue.push({value:object,path,depth});
 };
 offer(StandaloneServices.initialize({}),'StandaloneServices',0);offer(ObservableCodeEditor._map,'ObservableCodeEditor._map',0);offer(CommandsRegistry.getCommands(),'CommandsRegistry',0);
 for(let i=0;i<queue.length&&!truncated;i++){
  const {value,path,depth}=queue[i];
  try{
   if(value instanceof Map){collections.push({path,size:value.size,kind:'Map'});let n=0;for(const[k,v]of Map.prototype.entries.call(value)){offer(k,path+`.key[${n}]`,depth+1);offer(v,path+`.value[${n++}]`,depth+1);if(truncated)break;}}
   else if(value instanceof Set){collections.push({path,size:value.size,kind:'Set'});let n=0;for(const v of Set.prototype.values.call(value)){offer(v,path+`.entry[${n++}]`,depth+1);if(truncated)break;}}
   else{const descriptors=Object.getOwnPropertyDescriptors(value);for(const key of Reflect.ownKeys(descriptors)){if(key==='__proto__'||key==='prototype'||key==='constructor')continue;const d=Reflect.get(descriptors,key);if('value'in d)offer(d.value,path+'.'+String(key),depth+1);else accessors++;if(truncated)break;}}
  }catch{errors++;}
 }
 return{targets:targets.length,aliveTargets:targetMap.size,paths,collections,visited:seen.size,queued:queue.length,edges,opaque,accessors,depthLimited,errors,truncated};
}
