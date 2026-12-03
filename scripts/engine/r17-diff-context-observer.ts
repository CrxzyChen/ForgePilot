import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
// @ts-expect-error Private installed standalone service has no declarations.
import {StandaloneServices} from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices';
// @ts-expect-error Private installed context service token has no declarations.
import {IContextKeyService} from 'monaco-editor/esm/vs/platform/contextkey/common/contextkey';
const rows:{id:string;parent:number;original:number;modified:number}[]=[];
const contexts=()=>{const map=Reflect.get(StandaloneServices.get(IContextKeyService),'_contexts');if(!(map instanceof Map))throw Error('Unsupported context map');return map;};
export function captureDiffContexts(){
 const map=contexts();
 for(const e of monaco.editor.getDiffEditors()){
  const id=e.getId();if(rows.some(r=>r.id===id))continue;
  const ids=[e,e.getOriginalEditor(),e.getModifiedEditor()].map(editor=>Reflect.get(editor,'_contextKeyService')._myContextId);
  if(ids.some(id=>!Number.isInteger(id)||!map.has(id))||new Set(ids).size!==3)throw Error('Active context ownership mismatch');
  rows.push({id,parent:ids[0],original:ids[1],modified:ids[2]});
 }
 if(rows.length>44)throw Error('Context observation capacity');
}
export function inspectDiffContexts(){
 const map=contexts(),active=new Set(monaco.editor.getDiffEditors().map(e=>e.getId()));
 return rows.map(r=>({...r,active:active.has(r.id),parentPresent:map.has(r.parent),originalPresent:map.has(r.original),modifiedPresent:map.has(r.modified)}));
}
export function contextSnapshot(){const map=contexts();return{size:map.size,ids:[...map.keys()].sort((a,b)=>a-b),active:inspectDiffContexts().filter(r=>r.active)};}
