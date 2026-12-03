import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
// @ts-expect-error Private diagnostic reads the installed standalone service.
import { StandaloneServices } from 'monaco-editor/esm/vs/editor/standalone/browser/standaloneServices';
// @ts-expect-error Installed private token has no declaration.
import { IKeybindingService } from 'monaco-editor/esm/vs/platform/keybinding/common/keybinding';
const rows: {cycle:number;phase:string;kind:string;weak:WeakRef<object>}[]=[];
function counts(){return {diffs:monaco.editor.getDiffEditors().map(e=>({id:e.getId(),connected:e.getContainerDomNode().isConnected})),containers:Reflect.get(StandaloneServices.get(IKeybindingService),'_domNodeListeners').map((e:{domNode:HTMLElement})=>({connected:e.domNode.isConnected}))};}
function capture(cycle:number,phase:string){
 if(!Number.isInteger(cycle)||cycle<0||cycle>=256||!['metadata','file'].includes(phase)||rows.some(r=>r.cycle===cycle&&r.phase===phase))throw Error('Invalid or duplicate owner capture');
 const dialog=document.querySelector('.complete-change-review'),editors=monaco.editor.getDiffEditors().filter(e=>dialog?.contains(e.getContainerDomNode()));
 if(editors.length!==1)throw Error('Expected one registered review diff');
 const editor=editors[0],host=editor.getContainerDomNode();
 rows.push({cycle,phase,kind:phase+'-diff',weak:new WeakRef(editor)},{cycle,phase,kind:phase+'-host',weak:new WeakRef(host)});
 if(rows.length>1024)throw Error('Owner capture capacity');
 return {cycle,phase,totalWeakRefs:rows.length,counts:counts()};
}
function snapshot(cycle:number){
 const groups:Record<string,unknown>={};
 for(const kind of ['metadata-diff','metadata-host','file-diff','file-host']){
  const selected=rows.filter(r=>r.kind===kind);let alive=0,olderThan32Alive=0,oldestAliveCycle:number|null=null;
  for(const row of selected){const target=row.weak.deref();if(target){alive++;if(row.cycle<=cycle-32)olderThan32Alive++;oldestAliveCycle??=row.cycle;}}
  groups[kind]={created:selected.length,alive,collected:selected.length-alive,olderThan32Alive,oldestAliveCycle};
 }
 return{cycle,totalWeakRefs:rows.length,groups,counts:counts()};
}
Object.assign(window,{r17DiffOwnerProbe:Object.freeze({capture,snapshot,counts})});
