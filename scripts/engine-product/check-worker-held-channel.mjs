import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';

const contract=resolve('docs/development/contracts/N08-WORKER-HELD-BACKBUFFER.json');
const frozen=JSON.parse(readFileSync('artifacts/engine-product/N08/worker-held-before-uv1l0dte/snapshots.json','utf8'));
for(const row of frozen)assert.equal(hashFile(row.snapshot),row.sha256);
const native=resolve('artifacts/engine-product/N08/native-run-loop-build-cvar3hkh/game-runtime.exe');
assert.equal(hashFile(native),'5baae3f9393c79f557c55c9d25c9a03509709efca5e1cb63f1ec3e3e2d043471');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-held-channel-'));
const source=resolve('scripts/fixtures/controller-viewport-capture.ts'),probe=resolve('scripts/engine-product/worker-held-channel-probe.mjs');
const worker=resolve('studio/electron/renderer/viewport-render.worker.ts'),workerBundle=join(out,'worker.js'),edits=[];
const replace=(code,before,after,file)=>{assert.equal(code.split(before).length,2,`${file}: ${before}`);edits.push({file,before,after});return code.replace(before,after);};
const workerBuild=await build({entryPoints:[worker],outfile:workerBundle,bundle:true,platform:'browser',metafile:true,logLevel:'silent',plugins:[{name:'observe-real-worker-ownership-and-early-fence',setup(api){
 api.onLoad({filter:/(viewport-worker-server|viewport-worker-presenter|controller-gpu-candidate|viewport-render\.worker)\.ts$/},args=>{
  let code=readFileSync(args.path,'utf8');const edit=(a,b)=>{code=replace(code,a,b,args.path);};
  if(basename(args.path)==='viewport-worker-server.ts'){
   code=`import {observeOwnedGl} from ${JSON.stringify(resolve('scripts/engine-product/render-worker-picture-support.ts').replaceAll('\\','/'))};\n`+code;
   edit('  const resources=new ViewportWorkerResourceOwner()',`  const diagnostic=(globalThis as any).__ackDiagnostic={earlyFences:0,earlyPreparations:0,maxPendingPictures:0,pendingPictures:0,preparing:false};let owned:ReturnType<typeof observeOwnedGl>|undefined;\n  const resources=new ViewportWorkerResourceOwner()`);
   edit('    try{presenter?.dispose();}', '    diagnostic.earlyPreparations=presenter?.work.earlyPreparations??diagnostic.earlyPreparations;diagnostic.presenter=presenter?.work??diagnostic.presenter;try{presenter?.dispose();}');
   edit("kind:'closed',frames:frameCount", "kind:'closed',ackDiagnostics:{...diagnostic,owned:owned?.count??0},frames:frameCount");
   edit('          const attributes=context.getContextAttributes();','          owned=observeOwnedGl(context);(globalThis as any).__ackGl=context;(globalThis as any).__heldOwned=()=>owned!.count;const attributes=context.getContextAttributes();');
  }else if(basename(args.path)==='viewport-worker-presenter.ts'){
   edit('awaiting=++serial;', '(globalThis as any).__ackDiagnostic.pendingPictures++;(globalThis as any).__ackDiagnostic.maxPendingPictures=Math.max((globalThis as any).__ackDiagnostic.maxPendingPictures,(globalThis as any).__ackDiagnostic.pendingPictures);awaiting=++serial;');
   edit('held=picture;heldPictures++;',`held=picture;heldPictures++;(globalThis as any).__heldFreeze=true;(globalThis as any).postMessage({kind:'test-held',heldPictures,heldTransfers,serial,submission:picture.submission,tick:picture.snapshot.tick,bytes:picture.width*picture.height*4,owned:(globalThis as any).__heldOwned(),rafs:(globalThis as any).__heldRafs??0});`);
   edit("      const pending=webGlNeedsInputPresentation(canvas,input.inputPresentationRevision)?'idle':preparePendingWebGl3DPresentation(canvas,scheduler.token);", "      (globalThis as any).__ackDiagnostic.preparing=awaiting!==undefined;const pending=webGlNeedsInputPresentation(canvas,input.inputPresentationRevision)?'idle':preparePendingWebGl3DPresentation(canvas,scheduler.token);");
   edit("      if(awaiting!==undefined&&result==='ready')earlyReady++;", "      (globalThis as any).__ackDiagnostic.preparing=false;if(awaiting!==undefined&&result==='ready')earlyReady++;");
   edit('      awaiting=undefined;preparationCredit=false;', '      (globalThis as any).__ackDiagnostic.pendingPictures--;awaiting=undefined;preparationCredit=false;');
  }else if(basename(args.path)==='controller-gpu-candidate.ts'){
   edit('      gl.flush();','      if((globalThis as any).__ackDiagnostic?.preparing)(globalThis as any).__ackDiagnostic.earlyFences++;gl.flush();');
  }else{
   edit('frame:f=>scope.requestAnimationFrame(f)', 'frame:f=>scope.requestAnimationFrame(()=>{if((globalThis as any).__heldFreeze)return;(globalThis as any).__heldRafs=((globalThis as any).__heldRafs??0)+1;f();})');
   edit('scope.onmessage=event=>server.receive(event.data);',"scope.onmessage=event=>{if((event.data as any).kind==='test-lose-context'){const gl=(globalThis as any).__ackGl;gl.getExtension('WEBGL_lose_context').loseContext();}else if((event.data as any).kind==='test-resume-raf'){(globalThis as any).__heldFreeze=false;}else server.receive(event.data);};");
  }
  const snapshot=join(out,'instrumented-'+basename(args.path));writeFileSync(snapshot,code);return{contents:code,loader:'ts',resolveDir:dirname(args.path)};
 });
}}]});
const append=`\nimport{installAckProbe}from ${JSON.stringify(probe.replaceAll('\\','/'))};\ninstallAckProbe(${JSON.stringify(readFileSync(workerBundle,'utf8'))});`;
let code=readFileSync(source,'utf8');const edit=(a,b)=>{code=replace(code,a,b,source);};
edit('  if(existingNonPreservedContext){',`  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(append)});\n  if(existingNonPreservedContext){`);
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
edit(plugin,`plugins:[{name:'capture-current-3d-input-and-hold-host-raf',setup(api){api.onLoad({filter:/webgl3d-renderer\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='  nextPresentations.delete(input.canvas);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'  (globalThis as any).__n08Last3dInput=input;'+before);return{contents,loader:'ts',resolveDir:resolve('studio/electron/renderer')};});api.onLoad({filter:/viewport-worker-client\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const before='clock:{frame:f=>window.requestAnimationFrame(f),cancelFrame:h=>window.cancelAnimationFrame(h)}';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'clock:(globalThis as any).__n08AckHostClock??{frame:f=>window.requestAnimationFrame(f),cancelFrame:h=>window.cancelAnimationFrame(h)}');return{contents,loader:'ts',resolveDir:resolve('studio/electron/renderer')};});}}]`);
edit("{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,workerAck:await w.webContents.executeJavaScript('window.__n08AckResult')}");
edit("samples.push(await w.webContents.executeJavaScript('window.drawNext()'));", "{const sample=await w.webContents.executeJavaScript('window.drawNext().catch(e=>({probeError:{name:e.name,message:e.message,stack:e.stack,text:String(e)}}))');if(sample.probeError)throw Error(JSON.stringify(sample.probeError));samples.push(sample);}");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
const deps=await build({entryPoints:['studio/electron/renderer/EngineViewport.tsx',probe,'studio/workspace/studio-command-registry.ts','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-worker-ack',metafile:true,logLevel:'silent'});
const files=[];
await runEngineGate('N08','engine-product-development/1','worker-held-channel','ACTUAL_HELD_BACKBUFFER_WITH_FROZEN_PRODUCER_RAF',[
 {id:'held-host-raf-successor-pixels-coalescing-and-five-retirement-boundaries',async run(){
  const fixture=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(fixture.root,native,{render:true}),snapshots=[];
  try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
  const resultPath=await capture(join(out,'viewport'),fixture.root,snapshots,files),result=JSON.parse(readFileSync(resultPath,'utf8'));
  assert.equal(result.status,'PASS');assert.equal(result.release.owned,0);
  const p=result.workerAck;assert.equal(p.cases.length,16);assert.equal(p.pending,0);assert.deepEqual(p.publications.map(r=>r.tick),[0,121]);
  for(const row of p.cases)assert.equal(row.diagnostics.owned,0);assert(p.cases[0].diagnostics.earlyFences>0);
  return p;
 }}
],[import.meta.filename,source,probe,contract,...frozen.map(r=>r.snapshot),...Object.keys(deps.metafile.inputs),...Object.keys(workerBuild.metafile.inputs),native,resolve(dirname(native),'result.json'),'target/debug/kernelctl.exe','target/debug/ai-game-player.exe'],()=>{
 for(const e of readdirSync(out,{recursive:true,withFileTypes:true}))if(e.isFile()&&!e.parentPath.includes('user-data'))files.push(join(e.parentPath,e.name));return [...new Set(files)];
});
