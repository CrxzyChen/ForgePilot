/** Same saved authoring source: isolated UI, staged/exported Player and ordinary Studio. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,cpSync} from 'node:fs';
import {resolve,join,dirname,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
import {NativeUiAuthoringService} from '../studio/workspace/native-ui-authoring-service.ts';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../studio/workspace/native-texture-preparation.ts';
import {createNativePlayerPackagePreparer} from '../studio/workspace/player-build-service.ts';
const [bindingArg,attempt,projectArg]=process.argv.slice(2);assert(bindingArg&&attempt&&projectArg);
const binding=JSON.parse(readFileSync(bindingArg)),executable=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(executable),binding.sha256);assert.equal(binding.buildProfile,'release');
for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N14/04-ui-resources','ordinary-'+attempt);mkdirSync(out,{recursive:true});
const put=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=90000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');const rows=[];
try{
 for(const mode of ['player','studio']){
  const folder=join(out,mode),root=join(folder,'project'),observation=join(folder,'observation');mkdirSync(root,{recursive:true});mkdirSync(observation);
  const original=resolve(projectArg);cpSync(original,root,{recursive:true,filter:p=>!relative(original,p).split(sep).some(x=>['.git','.aigame','node_modules'].includes(x))});
  const catalog=JSON.parse(readFileSync(join(root,'ui/catalog.json'))),manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json')));
  const prepared=createNativePlayerPackagePreparer({imageInspectorExecutable:executable,uiFontPath})(root,{id:'fixture:n14-ui',name:'N14 UI Resources',version:'1'},manifest.scene,'engine-product');
  assert.equal(prepared.payload.runtime.native.ui.version,'native-ui-bundle/4');assert.equal(prepared.fontClosure.files.length,catalog.font.fonts.length);
  for(const f of catalog.font.fonts)assert(prepared.reachability.assets.includes(f.path));
  let service,worker,child,client,exit,stderr='',editor;const publications=[];
  try{
   let windowCommand,windowId=0;
   if(mode==='studio'){
    service=new NativePreviewService({projectRoot:root,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}),120000)).status,'running');
    windowCommand=command=>service.window({version:'window-control/1',window:windowId,command});
   }else{
    const stage=join(folder,'exported');mkdirSync(stage);
    const copied=await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}));
    assert(copied.copiedFiles>=catalog.font.fonts.length);for(const f of catalog.font.fonts)assert.equal(sha(join(stage,f.path)),f.sha256);
    const packagePath=join(stage,'player.json');await prepareNativeTextures(executable,packagePath);const owner='preview:n14-ui-resources';
    child=spawn(executable,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready);
    windowCommand=async command=>(await client.request('window',{version:'window-control/1',window:windowId,command})).state.window;
   }
   let state;
   await bounded((async()=>{for(;;){const listed=await windowCommand({kind:'list'});state=listed.windows[0];if(state?.tick>10&&state.renderer){windowId=state.display.id;break;}await wait(100)}})());
   const scale=state.display.scale;await windowCommand({kind:'resize',size:[Math.round(960*scale),Math.round(540*scale)]});await wait(600);state=await windowCommand({kind:'state'});
   const viewport=[state.viewport[0][0]/state.viewport[1],state.viewport[0][1]/state.viewport[1]];
   editor=new NativeUiAuthoringService(root,resolve('target/debug',process.platform==='win32'?'ui-runtime-v2.exe':'ui-runtime-v2'),{imageInspectorExecutable:executable,uiFontPath},new AbortController().signal,p=>{publications.push(p)});
   const draft=readFileSync(join(root,'ui/main.json'),'utf8');const view=await editor.execute('authoring.ui.open',{source:'ui/main.json',draft,baseHash:sha(join(root,'ui/main.json')),viewport});
   const initial=publications.at(-1);const button=initial.updates.find(n=>n.id==='collect');assert(button);
   // Explicit diagnostic touch enters Platform-fact -> Interaction -> actual UI hit -> bound action.
   const position=[(button.bounds.x+button.bounds.width/2)*scale,(button.bounds.y+button.bounds.height/2)*scale];
   for(let i=1;i<=2;i++){
    for(const phase of ['Start','End']){state=await windowCommand({kind:'input-inject-touch',event:{device:{id:4294967296,generation:1},contact:i,phase,position}});await wait(120);}
   }
   await wait(500);state=await windowCommand({kind:'state'});await editor.close();assert(!editor.owns(view.token));
   if(service){const stopped=await service.execute('player.preview.stop',{});assert(stopped.processRetired&&!stopped.forced);}else{await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
   const names=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(names.length,1);const report=JSON.parse(readFileSync(join(observation,names[0])));
   assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
   const ui=report.nativeUiRetirement;assert.equal(ui.status,'completed');assert(ui.after.closed);assert.deepEqual(ui.after.glyphResidency,{entries:0,payloadBytes:0,leasedEntries:0});
   const retained=ui.before.retained;assert.equal(retained.find(n=>n.id==='hud').text,'Collected 2');
   for(const expected of initial.updates){const actual=retained.find(n=>n.id===expected.id);assert(actual,expected.id);assert.deepEqual(actual.bounds,expected.bounds,expected.id+' bounds');assert.deepEqual(actual.text_style,expected.text_style,expected.id+' typography');if(expected.id!=='hud'){assert.equal(actual.text,expected.text);assert.deepEqual(actual.text_layout,expected.text_layout,expected.id+' text flow');}}
   assert.equal(initial.paint.raster.fontIdentity,ui.before.fontSet.identity);
   const row={mode,status:'PASS',viewport,scale,frames:report.framesPresented,projectFont:ui.before.fontSet,editorIdentity:initial.paint.raster.fontIdentity,retained,activated:ui.before.activated,windowUi:state.ui,retirement:report.retirement,fontFiles:prepared.fontClosure.files,report:join(observation,names[0]),scope:'Real composed UI button hit via bounded diagnostic touch; no physical-device claim.'};rows.push(row);put(mode+'.json',row);console.log('PASS',mode);
  }finally{await editor?.close();await service?.dispose();await worker?.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(folder,'stderr.log'),stderr);}
 }
 for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 assert.deepEqual(rows[0].retained,rows[1].retained);assert.deepEqual(rows[0].projectFont,rows[1].projectFont);
 put('result.json',{status:'PASS',target:process.platform,binding:bindingArg,source:projectArg,rows,scope:'Same authored project, standalone native UI/Text, ordinary Player/Studio and staged export resources. Performance/devices NOT_QUALIFIED.'});console.log(JSON.stringify({status:'PASS',out,cases:rows.length}));
}catch(error){put('failure.json',{status:'FAIL',rows,error:String(error),stack:error.stack});throw error;}
