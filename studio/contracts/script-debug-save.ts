import {ProjectError} from './project.ts';
import {validNativeSaveIdentity,type NativeSaveIdentity} from './native-save-evolution.ts';
import {validDebugProgressSlot} from './script-debug-progress.ts';
export const SCRIPT_DEBUG_SAVE='native-save-evolution-debug-save/1' as const;
export const SCRIPT_DEBUG_SAVE_COMMAND='runtime.script_debug.save_progress' as const;
export const SCRIPT_PROGRESS_CAPTURE='native-debug-committed-progress/1' as const;
export type ScriptProgressCapture={version:typeof SCRIPT_PROGRESS_CAPTURE;session:string;revision:string;stop:number;committedTick:number;progress:{definition:unknown;values:Record<string,unknown>}};
const exact=(v:unknown,keys:string):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
export function admitScriptProgressCapture(v:unknown):ScriptProgressCapture{
 const c=v as ScriptProgressCapture;
 if(!exact(v,'committedTick,progress,revision,session,stop,version')||c.version!==SCRIPT_PROGRESS_CAPTURE||typeof c.session!=='string'||!c.session.startsWith('session:')||typeof c.revision!=='string'||!/^[a-f0-9]{64}$/.test(c.revision)||![c.stop,c.committedTick].every(x=>Number.isSafeInteger(x)&&x>=0)||!exact(c.progress,'definition,values'))throw new ProjectError('SCRIPT_DEBUG_PROGRESS_CAPTURE','Invalid Runtime committed progress capture.');
 return c;
}
export type ScriptProgressSavePrepared={version:typeof SCRIPT_DEBUG_SAVE;identity:NativeSaveIdentity;capturedTick:number;mode:'committed-progress-only';world:'target-scene-defaults'};
export type ScriptProgressSaveReceipt=ScriptProgressSavePrepared&{slot:string;status:'saved';sha256:string};
export type ScriptProgressSaveResult={receipt:ScriptProgressSaveReceipt;sessionActive:boolean};
export function admitScriptProgressSave(v:unknown,complete:boolean):ScriptProgressSavePrepared|ScriptProgressSaveReceipt{
 const c=v as ScriptProgressSaveReceipt;
 if(!exact(v,complete?'capturedTick,identity,mode,sha256,slot,status,version,world':'capturedTick,identity,mode,version,world')||c.version!==SCRIPT_DEBUG_SAVE||!validNativeSaveIdentity(c.identity)||!Number.isSafeInteger(c.capturedTick)||c.capturedTick<0||c.mode!=='committed-progress-only'||c.world!=='target-scene-defaults'||complete&&(!validDebugProgressSlot(c.slot)||c.status!=='saved'||!/^[a-f0-9]{64}$/.test(c.sha256)))throw new ProjectError('SCRIPT_DEBUG_SAVE_RESPONSE','Invalid Application progress-save receipt.');
 return c;
}
export const SCRIPT_DEBUG_SAVE_TOOL={name:SCRIPT_DEBUG_SAVE_COMMAND,description:'Explicitly save only Runtime last committed structured progress, preserving the current suspended stack and stop. Application prepares a progress-only save; Host revalidates source/stop before atomic Storage replacement. A stop cancels preparation but joins a write already admitted; interruption after commit is unconfirmed, never reported as rollback. This does not save World or a VM stack.',inputSchema:{type:'object',required:['version','session','revision','stop','slot','write'],additionalProperties:false,properties:{version:{type:'string',enum:[SCRIPT_DEBUG_SAVE]},session:{type:'string',minLength:1},revision:{type:'string',minLength:1},stop:{type:'integer',minimum:0},slot:{type:'string',pattern:'^[a-z0-9][a-z0-9_-]{0,63}$'},write:{type:'string',enum:['replace']}}},annotations:{readOnlyHint:false,destructiveHint:true}};
