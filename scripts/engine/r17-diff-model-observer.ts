import * as monaco from 'monaco-editor/esm/vs/editor/editor.api';
type ObservedModel={_store:{_isDisposed:boolean;_toDispose:Set<unknown>}};
const rows:{id:string;weak:WeakRef<ObservedModel>}[]=[];
export function captureDiffModels(){
 for(const editor of monaco.editor.getDiffEditors()){
  const id=editor.getId();if(rows.some(r=>r.id===id))continue;
  const model=Reflect.get(editor,'_diffModelSrc').get()?.object as ObservedModel|undefined;
  if(!model||typeof model._store?._isDisposed!=='boolean'||!(model._store._toDispose instanceof Set))throw Error('Unsupported installed view model store');
  rows.push({id,weak:new WeakRef(model)});
 }
 if(rows.length>44)throw Error('View model observation capacity');
}
export function inspectDiffModels(){
 const active=new Set(monaco.editor.getDiffEditors().map(e=>e.getId()));
 return rows.map(r=>{const m=r.weak.deref();return{id:r.id,active:active.has(r.id),alive:!!m,disposed:m?m._store._isDisposed:null,disposables:m?m._store._toDispose.size:null};});
}
