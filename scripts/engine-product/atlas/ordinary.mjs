import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {fontFixture,texts} from '../fonts/fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {createNativePlayerPackagePreparer} from '../../../studio/workspace/player-build-service.ts';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N12',`atlas-ordinary-${attempt}`);mkdirSync(out);
const write=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const inventory=()=>{const r=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
const before=inventory();write('host-inputs.json',before);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const bounded=async(p,ms=30000)=>{let timer;try{return await Promise.race([p,new Promise((_,r)=>{timer=setTimeout(()=>r(Error('TIMEOUT')),ms)})]);}finally{clearTimeout(timer)}};
const results=[];
try {
 for(const mode of ['player','studio']){
  const folder=join(out,mode),root=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(root);mkdirSync(observation);
  const fixture=fontFixture(root);const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
  const prepare=createNativePlayerPackagePreparer({imageInspectorExecutable:exe,uiFontPath});
  const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));
  const prepared=prepare(root,{id:'fixture:fonts',name:'Fonts',version:'1'},manifest.scene,'engine-product');
  assert.equal(prepared.fontClosure.files.length,4);assert.equal(prepared.payload.runtime.native.ui.version,'native-ui-bundle/4');
  for(const face of fixture.font.fonts)assert(prepared.reachability.assets.includes(face.path));
  // Native font parsing participates in compiler admission, including inactive data.
  const catalogPath=join(root,'ui/catalog.json');const corrupt=structuredClone(fixture.catalog);corrupt.font.fonts[0].index=999;
  writeFileSync(catalogPath,JSON.stringify(corrupt));assert.throws(()=>prepare(root,{id:'fixture:fonts',name:'Fonts',version:'1'},manifest.scene,'engine-product'),e=>e.code==='NATIVE_UI_NATIVE_ADMISSION');writeFileSync(catalogPath,JSON.stringify(fixture.catalog));
  let service,worker,child,client,exit,stderr='',retired=false;
  try {
   let rpc;
   if(mode==='studio'){
    service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    const ready=await bounded(service.execute('player.preview.start',{quality:'high'}),120000);assert.equal(ready.status,'running');rpc=command=>service.window({version:'window-control/1',window:0,command});
   }else{
    const scratch=join(folder,'stage');mkdirSync(scratch);
    const copied=await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
    assert.equal(copied.copiedFiles,4);for(const f of fixture.font.fonts)assert.equal(sha(join(scratch,f.path)),f.sha256);
    const packagePath=join(scratch,'player.json');await prepareNativeTextures(exe,packagePath);
    const owner='preview:n12-fonts';child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);rpc=async command=>(await client.request('window',{version:'window-control/1',window:0,command})).state.window;
   }
   await bounded((async()=>{for(;;){const r=await rpc({kind:'list'});if(r.windows.length===1&&r.windows[0].tick>=10&&r.windows[0].renderer)break;await delay(100)}})());
   await delay(800);
   if(service){const stopped=await service.execute('player.preview.stop',{});assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);}
   else {await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
   retired=true;const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));
   assert.equal(report.failure,null);assert(report.framesPresented>0);assert(report.observation.presentationRows.length>0);assert(Object.values(report.retirement).every(v=>v===true));
   const ui=report.nativeUiRetirement;assert.equal(ui.status,'completed');assert(ui.before.fontSet.bytes>20_000_000);assert(ui.gpuCacheEntriesRetired>0);assert.equal(ui.before.paintNodesBuilt,texts.length);assert.deepEqual(ui.after.glyphResidency,{entries:0,payloadBytes:0,leasedEntries:0});assert(ui.after.closed);
   const retained=ui.before.retained.filter(n=>n.id.startsWith('text-')).sort((a,b)=>a.id.localeCompare(b.id));assert.equal(retained.length,texts.length);
   retained.forEach((n,i)=>{assert.equal(n.text,texts[i]);assert.equal(n.text_layout.version,'native-ui-text-layout/2');assert(n.text_layout.lines>0)});
   assert.equal(ui.before.diagnostics.filter(d=>d.code==='UI_GLYPH_REPLACEMENT').length,1);
   const atlas=report.renderService.staticResources.glyphAtlas;
   const after=report.renderService.staticResources.afterRetirement.glyphAtlas;
   assert(atlas,'ordinary text must use atlas pages');assert(atlas.work.pagesCreated>0);assert(atlas.work.glyphUploads>atlas.work.pagesCreated);assert(atlas.work.uploadBatches<atlas.work.glyphUploads);assert(atlas.work.cacheHits>0);
   assert(atlas.work.stagingBytes>=atlas.work.copiedBytes);assert(atlas.work.copiedBytes>=atlas.work.glyphBytes);
   assert.equal(after.pages,0);assert.equal(after.entries,0);assert.equal(after.pendingGlyphs,0);
   // Submitted-work retention is reported, not mistaken for physical VRAM release.
   assert(after.retiringPageBytes<=after.residentPageBytes);
   const result={atlas,after,mode,status:'PASS',retired,fontSet:ui.before.fontSet,retained,glyphTexturesRetired:ui.gpuCacheEntriesRetired,frames:report.framesPresented,report:join(observation,reports[0]),fontFiles:prepared.fontClosure.files};results.push(result);write(mode+'.json',result);console.log('PASS',mode,'actual glyph atlas',atlas.work);
  }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});}
 }
 assert.deepEqual(results[0].fontSet,results[1].fontSet);assert.deepEqual(results[0].retained,results[1].retained);
 assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.deepEqual(inventory(),before);
 write('result.json',{status:'PASS',binding:bindingArg,sha256:binding.sha256,sourcesUnchanged:true,cases:results,scope:'Ordinary release Player and Studio NativePreviewService with actual project font staging, native admission, shaped UI drawing, original text and clean retirement. Shared logical results exact, actual shared pages/batched uploads/retirement observed. Standalone UI editor protocol2 remains catalog5. Physical text/input, target devices and performance NOT_QUALIFIED.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:results});throw e;}
