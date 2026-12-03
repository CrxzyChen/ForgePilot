import {ProjectError} from './project.ts';
import {validNativeSaveIdentity,type NativeSaveIdentity} from './native-save-evolution.ts';
import {validStructuredGameFlowTransfer,type StructuredGameFlowTransfer} from './structured-game-progress.ts';

export const SCRIPT_DEBUG_PROGRESS_LOAD='native-save-evolution-debug-load/1' as const;
export const SCRIPT_DEBUG_PROGRESS_LOAD_WORLD='native-save-evolution-debug-load/3' as const;
export const SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT='native-save-evolution-debug-load/2' as const;
export const SCRIPT_DEBUG_PROGRESS_COMMAND='runtime.script_debug.load_progress' as const;
export type ScriptDebugProgressReceipt={version:typeof SCRIPT_DEBUG_PROGRESS_LOAD|typeof SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT|typeof SCRIPT_DEBUG_PROGRESS_LOAD_WORLD;slot:string;from:NativeSaveIdentity;to:NativeSaveIdentity;mode:'progress-only';originalSlot:'unchanged'};
/** One Application-produced candidate. No suspended VM or live World is serializable. */
export type ScriptDebugProgressCandidate=ScriptDebugProgressReceipt&{programRevision:string;transfer:StructuredGameFlowTransfer};
export function validDebugProgressSlot(v:unknown):v is string{return typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);}
export function admitDebugProgressCandidate(v:unknown):ScriptDebugProgressCandidate{
 const c=v as ScriptDebugProgressCandidate;
 if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).sort().join(',')!=='from,mode,originalSlot,programRevision,slot,to,transfer,version'
   ||(c.version!==SCRIPT_DEBUG_PROGRESS_LOAD&&c.version!==SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT&&c.version!==SCRIPT_DEBUG_PROGRESS_LOAD_WORLD)||!validDebugProgressSlot(c.slot)||!validNativeSaveIdentity(c.from)||!validNativeSaveIdentity(c.to)
   ||c.mode!=='progress-only'||c.originalSlot!=='unchanged'||typeof c.programRevision!=='string'||!/^[a-f0-9]{64}$/.test(c.programRevision)
   ||!validStructuredGameFlowTransfer(c.transfer)||c.transfer.mode!=='continue')
  throw new ProjectError('SCRIPT_DEBUG_PROGRESS_CANDIDATE','Invalid Application progress candidate.');
 return c;
}
export function debugProgressReceipt(c:ScriptDebugProgressCandidate):ScriptDebugProgressReceipt{
 return {version:c.version,slot:c.slot,from:c.from,to:c.to,mode:c.mode,originalSlot:c.originalSlot};
}
export const SCRIPT_DEBUG_PROGRESS_TOOL={name:SCRIPT_DEBUG_PROGRESS_COMMAND,description:'Explicit load/1 preserves /7-only admission; load/2 also admits progress-only /8. Read an ordinary-preview save slot through Application admission, migrate progress, then retire the old paused stack and hand off to a fresh source-debug session at target-scene defaults. Preparation failure preserves the old stop; no save writes. Old controls never target the new session.',inputSchema:{type:'object',required:['version','session','revision','stop','slot'],additionalProperties:false,properties:{version:{type:'string',enum:[SCRIPT_DEBUG_PROGRESS_LOAD,SCRIPT_DEBUG_PROGRESS_LOAD_CURRENT,SCRIPT_DEBUG_PROGRESS_LOAD_WORLD]},session:{type:'string',minLength:1},revision:{type:'string',minLength:1},stop:{type:'integer',minimum:0},slot:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,64}$'}}},annotations:{readOnlyHint:false,destructiveHint:false}};
