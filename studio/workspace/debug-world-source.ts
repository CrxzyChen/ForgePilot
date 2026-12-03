import {join} from 'node:path';
import {createNativePlayerPackagePreparer} from './player-build-service.ts';
import {readProjectManifest} from '../project/project-schema.ts';
import {nativeUiCompilerBackendV2,type NativeUiCompilerBackendV2} from '../compiler/native-ui-backend-v2.ts';
import {requestDebugWorldCandidate} from '../runtime-host/debug-progress-candidate.ts';
import {writeDebugWorld} from '../runtime-host/debug-progress-writer.ts';
import type {WorldCapture,WorldPrepared} from '../contracts/script-debug-world.ts';
import {runtimeProjectRevision} from '../runtime-host/runtime-input-log.ts';
import {ProjectError} from '../contracts/project.ts';
function source(root:string,backend:NativeUiCompilerBackendV2|undefined){
 const manifest=readProjectManifest(join(root,'project.aigame.json'));
 const compiled=createNativePlayerPackagePreparer(backend)(root,{id:manifest.id,name:manifest.name,version:'1'},manifest.entry.scene,manifest.engine.version);
 return {native:compiled.payload.runtime.native,scene:compiled.scene,root:join(root,'.aigame/local/native-preview-saves'),game:manifest.id};
}
export async function prepareDebugWorldSource(root:string,slot:string,revision:string,backend:NativeUiCompilerBackendV2|undefined,signal:AbortSignal){
 const check=()=>{if(signal.aborted)throw new ProjectError('SCRIPT_DEBUG_LOAD_CANCELLED','World preparation cancelled.');if(runtimeProjectRevision(root)!==revision)throw new ProjectError('SCRIPT_DEBUG_SOURCE_CHANGED','Saved source changed during World preparation.');};
 check();const request=source(root,backend);check();
 const candidate=await requestDebugWorldCandidate(nativeUiCompilerBackendV2(backend).imageInspectorExecutable,{...request,slot},signal);check();return candidate;
}
export function saveDebugWorldSource(root:string,slot:string,sceneKey:string|undefined,programRevision:string,capture:WorldCapture,backend:NativeUiCompilerBackendV2|undefined,signal:AbortSignal,admit:(p:WorldPrepared)=>Promise<void>){
 return writeDebugWorld(nativeUiCompilerBackendV2(backend).imageInspectorExecutable,{...source(root,backend),slot,sceneKey:sceneKey??null,programRevision,capture,write:'replace'},signal,admit);
}
