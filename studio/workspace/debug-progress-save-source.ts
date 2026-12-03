import {join} from 'node:path';
import {createNativePlayerPackagePreparer} from './player-build-service.ts';
import {readProjectManifest} from '../project/project-schema.ts';
import {nativeUiCompilerBackendV2,type NativeUiCompilerBackendV2} from '../compiler/native-ui-backend-v2.ts';
import {writeDebugProgress} from '../runtime-host/debug-progress-writer.ts';
import type {ScriptProgressCapture,ScriptProgressSavePrepared} from '../contracts/script-debug-save.ts';
export function saveDebugProgressSource(root:string,slot:string,sceneKey:string|undefined,programRevision:string,capture:ScriptProgressCapture,backend:NativeUiCompilerBackendV2|undefined,signal:AbortSignal,admitCommit:(prepared:ScriptProgressSavePrepared)=>Promise<void>){
 const manifest=readProjectManifest(join(root,'project.aigame.json'));
 const compiled=createNativePlayerPackagePreparer(backend)(root,{id:manifest.id,name:manifest.name,version:'1'},manifest.entry.scene,manifest.engine.version);
 return writeDebugProgress(nativeUiCompilerBackendV2(backend).imageInspectorExecutable,{native:compiled.payload.runtime.native,scene:compiled.scene,sceneKey:sceneKey??null,programRevision,capture,root:join(root,'.aigame/local/native-preview-saves'),game:manifest.id,slot,write:'replace'},signal,admitCommit);
}
