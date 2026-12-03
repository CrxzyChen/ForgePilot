import type {SourceHandoff} from '../../../../contracts/source-handoff.ts';
import type {DocumentSession} from './document-session.ts';
import type {EditorBuffer} from './editor-save-state.ts';
import {SourceHandoffCoordinator, type SourceChoice, type SourceChoicePrompt, type SourceSaveResult} from './source-handoff.ts';

type View = {prompt:SourceChoicePrompt|null;pending:boolean};
/** Per mounted project UI owner. Buffers, persistence and runtime stay with their original owners. */
export class SourceHandoffUI {
 readonly session:DocumentSession;
 readonly root:string;
 #coordinator=new SourceHandoffCoordinator();
 #active=false;
 #running:symbol|null=null;
 #resolve:((choice:SourceChoice)=>void)|null=null;
 #view:View={prompt:null,pending:false};
 #listeners=new Set<()=>void>();
 constructor(session:DocumentSession,root:string){this.session=session;this.root=root;}
 getSnapshot=():View=>this.#view;
 subscribe=(listener:()=>void)=>{this.#listeners.add(listener);return()=>{this.#listeners.delete(listener);};};
 activate=()=>{this.#active=true;};
 retire=()=>{
  this.#active=false;
  this.#coordinator.cancel();
  const resolve=this.#resolve;
  this.#resolve=null;this.#running=null;
  this.#view={prompt:null,pending:false};
  resolve?.('cancel');
 };
 #publish(view:View){if(this.#active){this.#view=view;for(const listener of this.#listeners)listener();}}
 choose=(choice:SourceChoice)=>{
  const resolve=this.#resolve;this.#resolve=null;
  this.#publish({...this.#view,prompt:null});resolve?.(choice);
 };
 cancel=()=>{this.#coordinator.cancel();this.choose('cancel');};
 async run<T>(action:string,save:(path:string,buffer:EditorBuffer)=>Promise<SourceSaveResult>,dispatch:(source:SourceHandoff)=>Promise<T>){
  if(!this.#active)throw Error('SOURCE_HANDOFF_CANCELLED');
  if(this.#running)throw Error('SOURCE_HANDOFF_BUSY: 制作来源交接尚未完成。');
  const token=Symbol(action);this.#running=token;
  const current=()=>this.#active&&this.#running===token;
  this.#publish({prompt:null,pending:true});
  try{return await this.#coordinator.run(this.session,this.root,action,{
   save,
   choose:prompt=>new Promise(resolve=>{
    if(!current()){resolve('cancel');return;}
    this.#resolve=resolve;this.#publish({prompt,pending:true});
   }),
  },source=>{
   if(!current())throw Error('SOURCE_HANDOFF_CANCELLED');
   this.#publish({prompt:null,pending:false});return dispatch(source);
  });}finally{
   if(current()){this.#running=null;this.#publish({prompt:null,pending:false});}
  }
 }
}
