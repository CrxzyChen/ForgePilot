import {ProjectError} from './project.ts';
import type {NativeSaveEvolution} from './native-save-evolution.ts';

/** Host composition only: no save format, migration execution or VM protocol change. */
export const SAVE_EVOLUTION_SOURCE_DEBUG = 'native-save-evolution-source-debug/1' as const;
export type SaveEvolutionDebugView = Readonly<{
 version:typeof SAVE_EVOLUTION_SOURCE_DEBUG;
 release:string;
 persistence:'ordinary-application-only';
}>;
export function validateSaveEvolutionDebugSelection(selection:unknown,scriptDebug:unknown):void {
 if(selection!==undefined&&(selection!==SAVE_EVOLUTION_SOURCE_DEBUG||scriptDebug!=='native-script-debug/1'))
  throw new ProjectError('SCRIPT_DEBUG_EVOLUTION_SELECTION','Select the explicit save-evolution source-debug composition.');
}
export function admitSaveEvolutionDebug(selection:unknown,scriptDebug:unknown,policy:NativeSaveEvolution|undefined):SaveEvolutionDebugView|undefined {
 validateSaveEvolutionDebugSelection(selection,scriptDebug);
 if(!policy)return undefined;
 if(selection===undefined)
  throw new ProjectError('NATIVE_SAVE_EVOLUTION_HOST_UNSUPPORTED','Save evolution requires ordinary Player or Studio NativePreview.');
 return Object.freeze({version:SAVE_EVOLUTION_SOURCE_DEBUG,release:policy.release,persistence:'ordinary-application-only'});
}
