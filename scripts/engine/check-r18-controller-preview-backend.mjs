import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {ModelImportPreviewRequests} from '../../studio/electron/model-import-preview-requests.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const observations='artifacts/engine-functional/r18-workbench-journey/run-hcrdXs/observations.json';
const seeds=readJson(observations).filter(r=>r.id!=='2d');
const base=resolve('artifacts/engine-functional/r18-controller-preview-backend');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),bundle=join(out,'animation-preview.mjs'),artifacts=[bundle];
const built=await build({entryPoints:['studio/animation/animation-resource-preview.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outfile:bundle,metafile:true,logLevel:'silent'});
const {buildAnimationResourcePreview}=await import(pathToFileURL(bundle).href);
const backend={imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const inputs=seeds.flatMap(row=>Object.entries(row.completedSource).map(([path,h])=>{const p=join(row.root,path);assert.equal(hashFile(p),h);return p;}));
await runEngineGate('R18','r18-engine-qualification/1','controller-preview-backend','BUNDLED_RESOURCE_COMPILATION_AND_TRUSTED_HOST_BOUNDARY_NOT_QUALIFICATION',seeds.map(row=>({id:row.id,async run(){
 const host=await NativeProjectSession.open(row.root,resolve('target/debug/game-runtime.exe'),{render:true,compilerBackend:backend});let frame;
 try{frame=host.renderSnapshot(1,0);}finally{await host.close();}
 const results=[];
 for(const part of frame.payload.controller.catalog.parts){
  const binding=frame.payload.drawables.find(d=>d.asset?.id===part.resource).animation;
  const input={kind:'animation-resource-preview',requestId:'combined-'+results.length,projectRoot:row.root,inspectorExecutable:backend.imageInspectorExecutable,resourceId:part.resource,expectedArtifactHash:part.sourceHash,expectedSourceHash:part.animationHash,binding,controller:frame.payload.controller.catalog};
  assert.throws(()=>buildAnimationResourcePreview(input),e=>e.code==='NATIVE_UI_BACKEND_UNAVAILABLE');
  const data=buildAnimationResourcePreview({...input,uiFontPath:backend.uiFontPath});
  assert.equal(data.controller.actorIds.length,32);assert.equal(data.parts.length,1);assert.equal(data.parts[0].vertexCount,384);
  assert.equal(data.artifactHash,part.sourceHash);assert.equal(data.sourceHash,part.animationHash);
  const {kind:_kind,projectRoot:_root,inspectorExecutable:_executable,...publicInput}=input;
  let ownerCalls=0;await assert.rejects(()=>new ModelImportPreviewRequests().animationResource({readAnimationResourcePreview(){ownerCalls++;throw Error('Untrusted path reached owner');}},{...publicInput,uiFontPath:backend.uiFontPath},()=>true),e=>e.diagnostic?.code==='MODEL_IMPORT_PREVIEW_REQUEST'&&e.diagnostic.path==='/preview');assert.equal(ownerCalls,0);
  results.push({resource:part.resource,actors:data.controller.actorIds.length,corners:data.parts[0].vertexCount,missingFontRejected:true,publicFontInjectionRejected:true});
 }
 const path=join(out,row.id+'.json');writeFileSync(path,JSON.stringify(results,null,2));artifacts.push(path);
 return{parts:results.length,actors:32,bundled:true,missingFontRejected:results.length,publicFontInjectionRejected:results.length};
}})),[process.argv[1],observations,'docs/design/R18-CONTROLLER-PREVIEW-BACKEND-CONTRACT.json',...Object.keys(built.metafile.inputs),...inputs,backend.uiFontPath,backend.imageInspectorExecutable,'target/debug/game-runtime.exe'],()=>artifacts);
