import {WORLD_SAVE,admitWorldSave,type WorldCapture,type WorldPrepared,type WorldReceipt} from '../contracts/script-debug-world.ts';
import {spawn} from 'node:child_process';
import {ProjectError} from '../contracts/project.ts';
import {admitScriptProgressSave,SCRIPT_DEBUG_SAVE,type ScriptProgressCapture,type ScriptProgressSavePrepared,type ScriptProgressSaveReceipt} from '../contracts/script-debug-save.ts';
/** Preparation is cancellable. After commit admission, join the writer; lost outcome is unconfirmed. */
export function writeDebugProgress(executable:string,request:{native:unknown;scene:unknown;sceneKey:string|null;programRevision:string;capture:ScriptProgressCapture;root:string;game:string;slot:string;write:'replace'},signal:AbortSignal,admitCommit:(prepared:ScriptProgressSavePrepared)=>Promise<void>):Promise<ScriptProgressSaveReceipt>{return writePrepared(executable,request,signal,p=>admitCommit(p as ScriptProgressSavePrepared),false) as Promise<ScriptProgressSaveReceipt>;}
export function writeDebugWorld(executable:string,request:{native:unknown;scene:unknown;sceneKey:string|null;programRevision:string;capture:WorldCapture;root:string;game:string;slot:string;write:'replace'},signal:AbortSignal,admitCommit:(prepared:WorldPrepared)=>Promise<void>):Promise<WorldReceipt>{return writePrepared(executable,request,signal,p=>admitCommit(p as WorldPrepared),true) as Promise<WorldReceipt>;}
function writePrepared(executable:string,request:{native:unknown;scene:unknown;sceneKey:string|null;programRevision:string;capture:ScriptProgressCapture|WorldCapture;root:string;game:string;slot:string;write:'replace'},signal:AbortSignal,admitCommit:(prepared:ScriptProgressSavePrepared|WorldPrepared )=>Promise<void>,world:boolean):Promise<ScriptProgressSaveReceipt|WorldReceipt>{
 if(signal.aborted)return Promise.reject(new ProjectError('SCRIPT_DEBUG_SAVE_CANCELLED','Save preparation cancelled.'));
 const input=JSON.stringify({version:world?WORLD_SAVE:SCRIPT_DEBUG_SAVE,...request})+'\n';
 if(Buffer.byteLength(input)>256*1024*1024)return Promise.reject(new ProjectError('SCRIPT_DEBUG_SAVE_CAPACITY','Source exceeds native process capacity.'));
 return new Promise((resolve,reject)=>{
  const child=spawn(executable,[world?'--save-debug-world':'--save-debug-progress'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  let bytes=Buffer.alloc(0),total=0,stderr='',phase:'preparing'|'admitting'|'committing'|'complete'='preparing',failure:unknown,result:ScriptProgressSaveReceipt|WorldReceipt|undefined,prepared:ScriptProgressSavePrepared|WorldPrepared|undefined;
  const uncertain=(detail:string)=>new ProjectError('SCRIPT_DEBUG_SAVE_UNCONFIRMED',`Save outcome is unconfirmed; inspect the slot before retrying. ${detail}`);
  const fail=(error:unknown)=>{failure??=phase==='committing'||phase==='complete'?uncertain(String(error)):error;child.kill();};
  const cancel=()=>{if(phase==='preparing'||phase==='admitting')fail(new ProjectError('SCRIPT_DEBUG_SAVE_CANCELLED','Save preparation cancelled; commit was not admitted.'));};
  signal.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(()=>fail(new ProjectError('SCRIPT_DEBUG_SAVE_TIMEOUT','Application progress writer timed out.')),30000);
  child.stderr.on('data',(v:Buffer)=>{if(Buffer.byteLength(stderr)+v.length<=8192)stderr+=v.toString('utf8');});
  child.on('error',fail);child.stdin.on('error',fail);
  child.stdout.on('data',(chunk:Buffer)=>{
   try{
    total+=chunk.length;if(total>256*1024)throw new ProjectError('SCRIPT_DEBUG_SAVE_CAPACITY','Writer response exceeds capacity.');
    bytes=Buffer.concat([bytes,chunk]);
    while(bytes.includes(10)){
     const end=bytes.indexOf(10),reply=JSON.parse(bytes.subarray(0,end).toString('utf8')) as {ok:boolean;phase?:string;receipt?:unknown;error?:string};bytes=bytes.subarray(end+1);
     if(reply.ok!==true)throw new ProjectError(reply.error??'SCRIPT_DEBUG_SAVE_RESPONSE',reply.error??'Application rejected the write.');
     if(reply.phase==='prepared'&&phase==='preparing'){
      prepared=(world?admitWorldSave(reply.receipt,false):admitScriptProgressSave(reply.receipt,false)) as ScriptProgressSavePrepared|WorldPrepared;phase='admitting';
      void admitCommit(prepared).then(()=>{if(failure||signal.aborted){cancel();return;}phase='committing';child.stdin.end('{"commit":true}\n');}).catch(fail);
     }else if(reply.phase==='complete'&&phase==='committing'){
      result=(world?admitWorldSave(reply.receipt,true):admitScriptProgressSave(reply.receipt,true)) as ScriptProgressSaveReceipt|WorldReceipt;
      if(result.slot!==request.slot||result.capturedTick!==('tick'in request.capture?request.capture.tick:request.capture.committedTick)||!prepared||Object.entries(prepared.identity).some(([k,v])=>result!.identity[k as keyof ScriptProgressSavePrepared['identity']]!==v))throw new ProjectError('SCRIPT_DEBUG_SAVE_RESPONSE','Writer returned another slot, identity or capture.');
      phase='complete';
     }else throw new ProjectError('SCRIPT_DEBUG_SAVE_RESPONSE','Unexpected writer phase.');
    }
   }catch(e){fail(e);}
  });
  child.on('close',code=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);if(failure){reject(failure);return;}if(code!==0||!result||bytes.length){reject(phase==='committing'||phase==='complete'?uncertain(stderr||`Writer exited ${code}`):new ProjectError('SCRIPT_DEBUG_SAVE_PROCESS',stderr||`Writer exited ${code}`));return;}resolve(result);});
  if(signal.aborted)cancel();else child.stdin.write(input);
 });
}
