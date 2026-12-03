/** Host-selected source debugging; never a Game SDK or live World DTO. */
import type {ScriptDebugProgressReceipt} from './script-debug-progress.ts';
import type {SaveEvolutionDebugView} from './save-evolution-debug.ts';
export const SCRIPT_DEBUG_VERSION = 'native-script-debug/1' as const;
export const SCRIPT_DEBUG_COMMANDS = ['runtime.script_debug.start','runtime.script_debug.configure','runtime.script_debug.read','runtime.script_debug.continue','runtime.script_debug.step'] as const;
export type ScriptSite = {id:number;line:number;column:number;functionName:string;variables:string[]};
export type ScriptModuleMap = {source:string;sourceHash:string;codeHash:string;sites:ScriptSite[]};
export type ScriptBreakpoint = {source:string;sourceHash:string;site:number};
export type ScriptDebugConfiguration = {breakpoints:ScriptBreakpoint[];watches:string[]};
export type ScriptVariable = {name:string;kind:string;value?:boolean|number|string;reason?:string};
export type ScriptDebugSnapshot = {
 version:typeof SCRIPT_DEBUG_VERSION;session:string;revision:string;state:'ready'|'running'|'paused'|'failed'|'aborted';
 stop:number;tick:number;system?:string;module?:string;object?:string|null;generation?:number|null;handler?:string;
 source?:string;sourceHash?:string;site?:ScriptSite;variables?:ScriptVariable[];omitted?:number;reason?:string;
};
export type ScriptDebugView = {worldDebug?:typeof import('./script-debug-world.ts').SCRIPT_DEBUG_WORLD;worldLoad?:import('./script-debug-world.ts').WorldLoadReceipt;snapshot:ScriptDebugSnapshot;modules:ScriptModuleMap[];configuration:ScriptDebugConfiguration;projectRevision:string;saveEvolution?:SaveEvolutionDebugView;progressLoad?:ScriptDebugProgressReceipt};
