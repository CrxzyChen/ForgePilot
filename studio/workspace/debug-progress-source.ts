import {join} from 'node:path';
import {createNativePlayerPackagePreparer} from './player-build-service.ts';
import {readProjectManifest} from '../project/project-schema.ts';
import {nativeUiCompilerBackendV2,type NativeUiCompilerBackendV2} from '../compiler/native-ui-backend-v2.ts';
import {requestDebugProgressCandidate} from '../runtime-host/debug-progress-candidate.ts';
import {runtimeProjectRevision} from '../runtime-host/runtime-input-log.ts';
import {ProjectError} from '../contracts/project.ts';

export async function prepareDebugProgressSource(root:string,slot:string,revision:string,backend:NativeUiCompilerBackendV2|undefined,signal:AbortSignal,version?:string){
 const assertCurrent=()=>{if(signal.aborted)throw new ProjectError('SCRIPT_DEBUG_LOAD_CANCELLED','Progress load cancelled.');if(runtimeProjectRevision(root)!==revision)throw new ProjectError('SCRIPT_DEBUG_SOURCE_CHANGED','Saved source changed while loading progress.');};
 assertCurrent();
 const manifest=readProjectManifest(join(root,'project.aigame.json'));
 const compiled=createNativePlayerPackagePreparer(backend)(root,{id:manifest.id,name:manifest.name,version:'1'},manifest.entry.scene,manifest.engine.version);
 assertCurrent();
 const candidate=await requestDebugProgressCandidate(nativeUiCompilerBackendV2(backend).imageInspectorExecutable,{native:compiled.payload.runtime.native,scene:compiled.scene,root:join(root,'.aigame/local/native-preview-saves'),game:manifest.id,slot},signal,version);
 assertCurrent();return candidate;
}
