import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';

const contract=resolve('docs/development/contracts/N08-RENDER-WORKER-CHANNEL.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-ordinary-')),files=[];
const source=resolve('scripts/fixtures/controller-viewport-capture.ts'),worker=resolve('studio/electron/renderer/viewport-render.worker.ts'),support=resolve('scripts/engine-product/render-worker-picture-support.ts');
const workerBundle=join(out,'worker.js'),workerEdits=[];
const workerBuild=await build({entryPoints:[worker],outfile:workerBundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'observe-real-worker-gl-retirement',setup(api){
  api.onLoad({filter:/viewport-worker-server\.ts$/},args=>{
    let contents=readFileSync(args.path,'utf8');const replace=(before,after)=>{assert.equal(contents.split(before).length,2);contents=contents.replace(before,after);workerEdits.push({before,after});};
    replace('  const resources=new ViewportWorkerResourceOwner()', '  let tracked;const resources=new ViewportWorkerResourceOwner()');
    replace('canvas=new OffscreenCanvas(1,1);',"canvas=new OffscreenCanvas(1,1);tracked=observeOwnedGl(canvas.getContext('webgl2',{antialias:true,alpha:false,preserveDrawingBuffer:true,desynchronized:false})!);");
    replace("kind:'closed',frames:frameCount", "kind:'closed',owned:tracked?.count??0,frames:frameCount");
    contents+='\nimport{observeOwnedGl}from '+JSON.stringify(support.replaceAll('\\','/'))+';';
    return{contents,loader:'ts',resolveDir:dirname(args.path)};
  });
}}]});
const workerCode=readFileSync(workerBundle,'utf8'),observer=resolve('studio/electron/renderer/viewport-worker-observation.ts').replaceAll('\\','/');
const clientExpression="new Worker(new URL('./viewport-render.worker.ts',import.meta.url),{type:'module'})";
const bundledExpression=`(()=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(workerCode)}],{type:'text/javascript'}));const worker=new Worker(url,{type:'module'});URL.revokeObjectURL(url);return worker;})()`;
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('const owned=new Set(),work=',`import{viewportWorkerPicture,observeViewportWorkerLifetimes}from ${JSON.stringify(observer)};const workerLifetimes=[];observeViewportWorkerLifetimes(e=>workerLifetimes.push(e));window.workerLifetimes=workerLifetimes;\nconst owned=new Set(),work=`);
replace("c.getContext('webgl2').isContextLost()", "(c.dataset.renderWorker==='true'?!viewportWorkerPicture(c):c.getContext('webgl2').isContextLost())");
replace('tick:current.tick,width:canvas().width',"worker:canvas().dataset.renderWorker==='true',workerPicture:viewportWorkerPicture(canvas()),tick:current.tick,width:canvas().width");
replace("window.release=async()=>{root.unmount();for(let i=0;i<8;i++)await next();return{owned:owned.size,work}};", "window.release=async()=>{root.unmount();for(let i=0;i<300;i++){await next();if(workerLifetimes.filter(e=>e.phase==='started').length===workerLifetimes.filter(e=>e.phase==='retired').length)break;}return{owned:owned.size,work,workerLifetimes}};");
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
replace(plugin,`plugins:[{name:'bundle-ordinary-worker-url',setup(api){api.onLoad({filter:/viewport-worker-client\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before=${JSON.stringify(clientExpression)};assert.equal(contents.split(before).length,2);contents=contents.replace(before,${JSON.stringify(bundledExpression)});return{contents,loader:'ts',resolveDir:dirname(args.path)};});}}]`);
replace("import {join,resolve} from 'node:path';","import {join,resolve,dirname} from 'node:path';");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,workerEdits,generated,generatedSha256:hashFile(generated)},null,2));
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx','studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-render-worker-ordinary',metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','render-worker-ordinary','ORDINARY_ENGINE_VIEWPORT_DEFAULT_WORKER_ENTRY',[
  {id:'ordinary32actor128part-three-frames-stable-content-and-graceful-gpu-retirement',async run(){
    const fixture=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(fixture.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots=[];
    try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
    const resultPath=await capture(join(out,'viewport'),fixture.root,snapshots,files),r=JSON.parse(readFileSync(resultPath,'utf8'));
    assert.equal(r.status,'PASS');assert.equal(r.samples.length,3);assert.equal(r.release.owned,0);
    for(const s of r.samples){assert(s.worker&&s.workerPicture);assert.equal(s.width,1280);assert.equal(s.height,720);assert.equal(s.selected.gpu.residentDrawables,128);assert.equal(s.selected.gpu.pendingOutputs,0);assert.equal(s.selected.cadence.pendingActors,0);assert.equal(s.workerPicture.tick,s.tick);}
    const starts=r.release.workerLifetimes.filter(e=>e.phase==='started'),ends=r.release.workerLifetimes.filter(e=>e.phase==='retired');
    assert.equal(starts.length,1);assert.equal(ends.length,1);assert.equal(starts[0].epoch,ends[0].epoch);
    // The original fixture publishes 12 additional mutable, sequence-only
    // envelopes in stable(). They remain admitted frames, not runtime Tick work.
    const end=ends[0];assert(!end.forced);assert.equal(end.reply.owned,0);assert.equal(end.reply.resources.bytes,0);assert.equal(end.reply.images.bytes,0);assert.equal(end.reply.frames,3+12);
    assert.equal(r.stable.before.workerPicture.epoch,r.stable.after.workerPicture.epoch);
    return r;
  }},
],[import.meta.filename,source,support,contract,...Object.keys(deps.metafile.inputs),...Object.keys(workerBuild.metafile.inputs),'target/debug/game-runtime.exe','target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{
  for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&!e.parentPath.includes('user-data'))files.push(join(e.parentPath,e.name));return [...new Set(files)];
});
