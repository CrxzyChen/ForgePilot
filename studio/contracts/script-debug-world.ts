import {ProjectError} from './project.ts';
import {validNativeSaveIdentity,type NativeSaveIdentity} from './native-save-evolution.ts';
import {validDebugProgressSlot} from './script-debug-progress.ts';
export const SCRIPT_DEBUG_WORLD='native-save-evolution-world-debug/1' as const;
export const WORLD_SAVE='native-save-evolution-debug-world-save/1' as const;
export const WORLD_LOAD='native-save-evolution-debug-world-load/1' as const;
export const WORLD_COMMANDS=['runtime.script_debug.commit_tick','runtime.script_debug.save_world','runtime.script_debug.load_world'] as const;
const exact=(v:unknown,keys:string):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===keys;
const integer=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const hash=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export type WorldCapture={version:'native-debug-world-capture/1';session:string;revision:string;stop:number;tick:number;progress:unknown;encoded:unknown};
export function admitWorldCapture(v:unknown):WorldCapture{
 const c=v as WorldCapture;
 if(!exact(v,'encoded,progress,revision,session,stop,tick,version')||c.version!=='native-debug-world-capture/1'||typeof c.session!=='string'||!c.session.startsWith('session:')||!hash(c.revision)||!integer(c.stop)||!integer(c.tick))throw new ProjectError('SCRIPT_DEBUG_WORLD_CAPTURE','Invalid Runtime World capture.');return c;
}
export type WorldPrepared={version:typeof WORLD_SAVE;identity:NativeSaveIdentity;capturedTick:number;mode:'committed-world';stack:'not-saved';presentation:'rebuilt'};
export type WorldReceipt=WorldPrepared&{slot:string;status:'saved';sha256:string};
export type WorldSaveResult={receipt:WorldReceipt;sessionActive:boolean};
export function admitWorldSave(v:unknown,complete:boolean):WorldPrepared|WorldReceipt{
 const c=v as WorldReceipt;
 if(!exact(v,complete?'capturedTick,identity,mode,presentation,sha256,slot,stack,status,version':'capturedTick,identity,mode,presentation,stack,version')||c.version!==WORLD_SAVE||!validNativeSaveIdentity(c.identity)||!integer(c.capturedTick)||c.mode!=='committed-world'||c.stack!=='not-saved'||c.presentation!=='rebuilt'||complete&&(!validDebugProgressSlot(c.slot)||c.status!=='saved'||!hash(c.sha256)))throw new ProjectError('SCRIPT_DEBUG_SAVE_RESPONSE','Invalid Application World receipt.');return c;
}
export type WorldCandidate={version:typeof WORLD_LOAD;slot:string;identity:NativeSaveIdentity;programRevision:string;tick:number;runtimeVersion:number;runtimeSave:Record<string,unknown>;stack:'new-session';presentation:'rebuilt'};
export type WorldLoadReceipt=Omit<WorldCandidate,'runtimeSave'|'runtimeVersion'|'programRevision'>;
export function admitWorldCandidate(v:unknown):WorldCandidate{
 const c=v as WorldCandidate;
 if(!exact(v,'identity,presentation,programRevision,runtimeSave,runtimeVersion,slot,stack,tick,version')||c.version!==WORLD_LOAD||!validDebugProgressSlot(c.slot)||!validNativeSaveIdentity(c.identity)||!hash(c.programRevision)||!integer(c.tick)||![1,2,3,4,5].includes(c.runtimeVersion)||c.runtimeSave?.version!==`native-player-save/${c.runtimeVersion}`||c.stack!=='new-session'||c.presentation!=='rebuilt')throw new ProjectError('SCRIPT_DEBUG_WORLD_CANDIDATE','Invalid Application World candidate.');return c;
}
export function worldLoadReceipt(c:WorldCandidate):WorldLoadReceipt{const {runtimeSave:_,runtimeVersion:__,programRevision:___,...receipt}=c;return receipt;}
const identity={session:{type:'string'},revision:{type:'string'},stop:{type:'integer',minimum:0}};
export const WORLD_TOOLS=WORLD_COMMANDS.map(name=>{const save=name.endsWith('save_world'),load=name.endsWith('load_world');return {name,description:save?'Save the complete committed Runtime World at a ready boundary. Never resumes a paused statement. Explicit replacement; no paused stack or transient Presentation history.':load?'Restore exact-source World into a new debug session, retaining saved Tick; reject pure progress and cross-release World substitution.':'Explicitly execute the remainder of the suspended Tick, bypassing its source breakpoints until commit, then pause at the boundary. Normal game effects may occur; failure remains terminal.',inputSchema:{type:'object',additionalProperties:false,required:['session','revision','stop',...(save||load?['version','slot']:[]),...(save?['write']:[])],properties:{...identity,...(save||load?{version:{type:'string',enum:[save?WORLD_SAVE:WORLD_LOAD]},slot:{type:'string',pattern:'^[a-z0-9][a-z0-9_-]{0,63}$'}}:{}),...(save?{write:{type:'string',enum:['replace']}}:{})}},annotations:{readOnlyHint:false,destructiveHint:true}};});
