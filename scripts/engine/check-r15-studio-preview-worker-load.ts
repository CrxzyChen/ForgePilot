import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {commandError} from '../../studio/commands/command-result.ts';
import {build} from 'esbuild';
import {build as viteBuild} from 'vite';
import {mikktspaceBundlePlugin} from '../mikktspace-bundle-plugin.mjs';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {startModelResourcePreview,startAnimationResourcePreview,startAnimationImportInspection,startModelResourceQuery,importedPreviewProcessCount} from '../../studio/model/model-import-preview-executor.ts';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {neutralAnimationGlb} from '../r10/neutral-animation-glb.ts';
import {hashFile,runEngineGate} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-preview-worker-load-before/run-xqZ85g/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(baseline.status,'PASS');const original=baseline.cases[0].details.worker;assert.equal(hashFile(original),baseline.artifactHashes[original]);
mkdirSync('artifacts/engine-functional/r15-preview-worker-load',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-preview-worker-load/run-')),worker=join(out,'worker.js'),pkg=join(out,'package.json');
const bundle=await build({entryPoints:['studio/model/model-import-preview-worker.ts'],outfile:worker,bundle:true,platform:'node',format:'esm',packages:'external',metafile:true,logLevel:'silent'});writeFileSync(pkg,'{"type":"module"}');const files=[worker,pkg];
let modelPair:{input:any;expected:any}|undefined,inspectionPair:{input:any;expected:any}|undefined;
await runEngineGate('R15','r15-render-animation/1','studio-preview-worker-load','CONSTRUCTION',[{id:'exact-original-resource-replies-all4parts-lazy-import-errors-cancel-and-process-close',async run(){
 const originalSource=readFileSync(join(resolve('artifacts/engine-functional/R15/studio-preview-worker-load-before/run-xqZ85g'),baseline.sourceSnapshots['studio/model/model-import-preview-worker.ts']),'utf8');
 assert(readFileSync('studio/model/model-import-preview-builders.ts','utf8').startsWith(originalSource.slice(0,originalSource.indexOf('process.once('))),'original builder bodies changed');
 const f=createControllerInputProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});let snapshot;
 try{snapshot=host.renderSnapshot(1,0)!;}finally{await host.close();}
 const parts=[...new Map(snapshot.payload.drawables.filter(d=>d.animation&&d.asset).map(d=>[d.asset!.id,d])).values()];assert.equal(parts.length,4);
 const rows:any[]=[],options=(path:string)=>({workerUrl:pathToFileURL(path)});
 async function pair(label:string,start:typeof startModelResourcePreview|typeof startAnimationResourcePreview|typeof startAnimationImportInspection,input:any){
  const began=performance.now(),old=await start(input,options(original)).result,oldMs=performance.now()-began,next=performance.now(),current=await start(input,options(worker)).result;assert.deepEqual(current,old,label);assert.equal(importedPreviewProcessCount(),0);rows.push({label,oldMs,currentMs:performance.now()-next,exactOriginalReply:true});return current;
 }
 const requests=[];
 for(let index=0;index<parts.length;index++){
  const d=parts[index]!,binding=d.animation!;assert.equal(binding.schemaVersion,'1.9.0');
  const common={projectRoot:f.root,requestId:'resource-'+index,resourceId:d.asset!.id,expectedArtifactHash:d.asset!.derivedHash??d.asset!.sourceHash,inspectorExecutable:resolve('target/release/ai-game-player.exe')};
  const modelInput={...common,kind:'resource-preview'};const expected=await pair('model-'+index,startModelResourcePreview,modelInput);if(index===0)modelPair={input:modelInput,expected};
  const animation={...common,kind:'animation-resource-preview' as const,binding,controller:snapshot.payload.controller!.catalog,expectedSourceHash:binding.sourceHash,...(d.constraints?{constraints:d.constraints}:{}),...(d.morph?{morph:d.morph}:{})};requests.push(animation);await pair('animation-'+index,startAnimationResourcePreview,animation);
 }
 const bytes=neutralAnimationGlb(4);writeFileSync(join(f.root,'assets/worker-load-source.glb'),bytes);
 const inspectionInput={kind:'animation-inspect',projectRoot:f.root,inspectorExecutable:resolve('target/release/ai-game-player.exe'),requestId:'inspect',source:{sourcePath:'assets/worker-load-source.glb',expectedSourceHash:createHash('sha256').update(bytes).digest('hex'),importId:'import:worker-load',animationId:'animation:worker-load',modelId:'model:worker-load',resourceId:'mesh:worker-load',name:'Worker load comparison',ticksPerSecond:60,missingNormals:'reject'}};
 inspectionPair={input:inspectionInput,expected:await pair('lazy-animation-inspection',startAnimationImportInspection,inspectionInput)};
 for(const[label,input]of [['stale-artifact',{...requests[0],expectedArtifactHash:'f'.repeat(64)}],['stale-source',{...requests[0],expectedSourceHash:'f'.repeat(64)}],['stale-controller',{...requests[0],controller:{...requests[0]!.controller,controllerHash:'f'.repeat(64)}}]] as const){
  const failures=[];for(const path of[original,worker]){try{await startAnimationResourcePreview(input,options(path)).result;assert.fail('invalid preview accepted');}catch(error:any){assert(['ModelDocumentError','ProjectError','AnimationSourceError'].includes(error.name));failures.push(commandError(error));}}assert.deepEqual(failures[0],failures[1],label);rows.push({label,exactOriginalError:true});
 }
 const query={kind:'resource-query' as const,projectRoot:f.root,inspectorExecutable:resolve('target/release/ai-game-player.exe'),requestId:'query',path:'models/imports/'+'0'.repeat(64)+'/model.import.json',resourceId:'mesh:absent'};const errors=[];
 for(const path of[original,worker]){try{await startModelResourceQuery(query,options(path)).result;assert.fail('missing descriptor accepted');}catch(error:any){errors.push(error.diagnostic);}}assert(errors[0]);assert.deepEqual(errors[0],errors[1]);
 const task=startAnimationResourcePreview(requests[0]!,options(worker));assert.equal(importedPreviewProcessCount(),1);task.cancel();await assert.rejects(task.result,(error:any)=>commandError(error).code==='MODEL_IMPORT_PREVIEW_CANCELLED');await task.closed;assert.equal(importedPreviewProcessCount(),0);
 const raw=join(out,'comparison.json');writeFileSync(raw,JSON.stringify({rows,negativeQuery:true,cancelled:true,actualProcessesAfterClose:0,scope:'Exact original isolated-worker replies and errors; per-process elapsed includes startup, not default cold qualification'}));files.push(raw,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 return{raw,rows,actualProcessesAfterClose:0,defaultCold:'NOT_RUN'};
}},{id:'installed-vite-worker-layout-loads-readonly-entry-and-lazy-builder-chunk',async run(){
 assert(modelPair&&inspectionPair);const dir=join(out,'installed-worker');
 await viteBuild({configFile:false,logLevel:'error',plugins:[mikktspaceBundlePlugin()],build:{outDir:dir,emptyOutDir:false,target:'node22',sourcemap:true,lib:{entry:resolve('studio/model/model-import-preview-worker.ts'),formats:['es'],fileName:()=> 'worker.js'},rolldownOptions:{external:id=>id==='electron'||id==='typescript'||id.startsWith('node:')}}});
 const installed=pathToFileURL(join(dir,'worker.js'));assert.deepEqual(await startModelResourcePreview(modelPair.input,{workerUrl:installed}).result,modelPair.expected);assert.deepEqual(await startAnimationImportInspection(inspectionPair.input,{workerUrl:installed}).result,inspectionPair.expected);assert.equal(importedPreviewProcessCount(),0);const outputs=readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));files.push(...outputs);assert(outputs.some(p=>p.endsWith('.js')&&!p.endsWith('worker.js')),'lazy chunk missing');return{outputs,readOnlyAndLazyReplyExact:true,installation:'NOT_REQUESTED_NOT_RUN'};
}}],['scripts/engine/check-r15-studio-preview-worker-load.ts',...Object.keys(bundle.metafile!.inputs),'studio/model/model-import-preview-executor.ts','scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','docs/design/R15-STUDIO-PREVIEW-WORKER-LOAD-CONTRACT.json',baselinePath,original,'target/release/game-runtime.exe','target/release/ai-game-player.exe'],()=>files);
