import {WORLD_LOAD,admitWorldCandidate,type WorldCandidate} from '../contracts/script-debug-world.ts';
import {spawn} from 'node:child_process';
import {ProjectError} from '../contracts/project.ts';
import {admitDebugProgressCandidate,SCRIPT_DEBUG_PROGRESS_LOAD,type ScriptDebugProgressCandidate} from '../contracts/script-debug-progress.ts';

/** Trusted process composition. Application owns storage reads and all migration semantics. */
export function requestDebugProgressCandidate(executable:string,request:{native:unknown;scene:unknown;root:string;game:string;slot:string},signal:AbortSignal,version:string=SCRIPT_DEBUG_PROGRESS_LOAD):Promise<ScriptDebugProgressCandidate>{return requestCandidate(executable,request,signal,version,false) as Promise<ScriptDebugProgressCandidate>;}
export function requestDebugWorldCandidate(executable:string,request:{native:unknown;scene:unknown;root:string;game:string;slot:string},signal:AbortSignal):Promise<WorldCandidate>{return requestCandidate(executable,request,signal,WORLD_LOAD,true) as Promise<WorldCandidate>;}
async function requestCandidate(executable:string,request:{native:unknown;scene:unknown;root:string;game:string;slot:string},signal:AbortSignal,version:string,world:boolean):Promise<ScriptDebugProgressCandidate|WorldCandidate>{
 if(signal.aborted)throw new ProjectError('SCRIPT_DEBUG_LOAD_CANCELLED','Progress load cancelled.');
 const input=JSON.stringify({version,...request});
 if(Buffer.byteLength(input)>256*1024*1024)throw new ProjectError('SCRIPT_DEBUG_LOAD_CAPACITY','Admitted source exceeds the existing native process frame capacity.');
 return new Promise((resolve,reject)=>{
  const child=spawn(executable,[world?'--prepare-debug-world':'--prepare-debug-progress'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
  const chunks:Buffer[]=[];let stderr='',failure:ProjectError|undefined,bytes=0;
  const fail=(error:ProjectError)=>{failure??=error;child.kill();};
  const cancel=()=>fail(new ProjectError('SCRIPT_DEBUG_LOAD_CANCELLED','Progress load cancelled.'));
  const timeout=setTimeout(()=>fail(new ProjectError('SCRIPT_DEBUG_LOAD_TIMEOUT','Application progress preparation timed out.')),30000);
  signal.addEventListener('abort',cancel,{once:true});
  child.stdout.on('data',(data:Buffer)=>{bytes+=data.length;if(bytes>(world?256*1024*1024:128*1024))fail(new ProjectError('SCRIPT_DEBUG_LOAD_CAPACITY','Application receipt exceeds its bounded capacity.'));else chunks.push(data);});
  child.stderr.on('data',(data:Buffer)=>{if(Buffer.byteLength(stderr)+data.length<=8192)stderr+=data.toString('utf8');});
  child.on('error',error=>{failure??=new ProjectError('SCRIPT_DEBUG_LOAD_PROCESS',String(error));});
  child.stdin.on('error',error=>{failure??=new ProjectError('SCRIPT_DEBUG_LOAD_PROCESS',String(error));});
  child.on('close',code=>{
   clearTimeout(timeout);signal.removeEventListener('abort',cancel);
   if(failure){reject(failure);return;}
   try{
    if(code!==0)throw new ProjectError('SCRIPT_DEBUG_LOAD_PROCESS',stderr.trim()||`Application exited ${code}.`);
    const reply=JSON.parse(Buffer.concat(chunks).toString('utf8')) as {ok:boolean;candidate?:unknown;error?:string};
    if(reply.ok!==true)throw new ProjectError(reply.error??'SCRIPT_DEBUG_LOAD_RESPONSE',reply.error??'Invalid Application receipt.');
    const candidate=world?admitWorldCandidate(reply.candidate):admitDebugProgressCandidate(reply.candidate);
    if(candidate.slot!==request.slot||candidate.version!==version)throw new ProjectError('SCRIPT_DEBUG_LOAD_RESPONSE','Application returned a different slot.');
    resolve(candidate);
   }catch(error){reject(error);}
  });
  if(signal.aborted)cancel();else child.stdin.end(input);
 });
}
