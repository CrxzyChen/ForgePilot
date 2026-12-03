import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname,relative} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2];assert(preparedPath);const prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const contract='docs/testing/R16-WORKBENCH-UI-RETENTION-v1.json',fixturePath='artifacts/engine-functional/r17-player-control/run-5ffwqbdv/result.json';
const fixture=readJson(fixturePath),seed=fixture.cases.find(c=>c.id==='ui-sprite-audio');assert(seed);
const base=resolve('artifacts/engine-functional/r16-workbench-ui-retention'),out=mkdtempSync(join(base,'run-')),root=join(out,'project');mkdirSync(root);
const inputs=new Set([process.argv[1],preparedPath,fixturePath,contract,prepared.runtimeExecutable,'scripts/engine/evidence.ts',...Object.keys(prepared.sources),...Object.keys(prepared.hashes)]),artifacts=[];
for(const e of readdirSync(seed.root,{recursive:true,withFileTypes:true})){
 if(!e.isFile())continue;const p=join(e.parentPath,e.name),rel=relative(seed.root,p);if(rel.split(/[\\/]/u).includes('.aigame'))continue;
 assert.equal(hashFile(p),fixture.hashes[p]);inputs.add(p);const dest=join(root,rel);mkdirSync(dirname(dest),{recursive:true});copyFileSync(p,dest);
}
const script=join(root,'scripts/ui-audio.ts'),originalScript=readFileSync(script,'utf8');
const replacement="import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){ctx.writeField('fixture:row-000','instance:ui','/text','帧'+ctx.tick);}});\n";
writeFileSync(script,replacement);const adaptation=join(out,'fixture-adaptation.json');writeFileSync(adaptation,JSON.stringify({source:seed.root,originalScript,replacement,scope:'UI-only diagnostic; no audio play workload'},null,2));artifacts.push(adaptation);
for(const e of readdirSync(root,{recursive:true,withFileTypes:true}))if(e.isFile())inputs.add(join(e.parentPath,e.name));
const entry=join(out,'main.mjs');writeFileSync(entry,`
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {app} from 'electron';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(prepared.applicationRoot)};
const cycles=[],errors=[];let win,started=false;
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=code=>win.webContents.executeJavaScript(code);
async function wait(code){const deadline=Date.now()+45000;while(Date.now()<deadline){const result=await js(code);if(result)return result;await new Promise(r=>setTimeout(r,25));}throw Error('Wait failed '+code+' '+await js('document.body.innerText.slice(-3000)'));}
const click=selector=>js('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');if(!e)throw Error("Missing control");e.click();return true;})()');
const ui=(name,args={})=>js('(async()=>{const r=await window.aiGameStudio.workspace.nativeUi('+JSON.stringify(root)+','+JSON.stringify('runtime.ui.'+name)+','+JSON.stringify(args)+');if(!r.ok)throw Error(JSON.stringify(r.error));return r.value;})()');
const runtime=()=>js('(async()=>{const r=await window.aiGameStudio.workspace.snapshot();if(!r.ok)throw Error(JSON.stringify(r.error));return r.value.runtime;})()');
async function probe(){if(started)return;started=true;let failure;try{
 await wait("!!document.querySelector('.titlebar-run button[title=运行游戏]') && typeof window.r16UiRetentionSnapshot==='function'");
 await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
 if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');const parent=app.getAppMetrics().find(v=>v.pid===process.pid);write('parent-identity',{pid:process.pid,creationTime:parent.creationTime});
 const tokens=new Set();let previousGroups={};
 for(let cycle=0;cycle<39;cycle++){
  const dpi=[1,1.5,2][cycle%3];win.webContents.setZoomFactor(dpi);win.setContentSize(Math.round(2000*dpi),Math.round(1600*dpi));
  await wait('devicePixelRatio==='+dpi);await js('window.r16UiRetentionCycle('+cycle+')');
  await click('.titlebar-run button[title="运行游戏"]');await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");
  const current=await ui('current');assert(current&&current.version==='native-ui-view/2');assert(!tokens.has(current.token));tokens.add(current.token);
  const start=await runtime();assert.equal(start.status,'running');let previousText='',texts=[];
  for(let frame=0;frame<12;frame++){
   await wait("(()=>{const t=document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label');return /^帧[0-9]+$/.test(t)&&t!=="+JSON.stringify(previousText)+";})()");
   const observation=await js("(()=>{const row=document.querySelector('[data-ui-id=row-000]'),c=row.querySelector('canvas'),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let ink=0;for(let i=3;i<data.length;i+=4)if(data[i])ink++;return{text:row.getAttribute('aria-label'),ink,nodes:document.querySelectorAll('[data-game-ui] [data-ui-id]').length,dpi:devicePixelRatio};})()");
   assert.notEqual(observation.text,previousText);assert.equal(observation.nodes,24);assert.equal(observation.dpi,dpi);assert(observation.ink>0);texts.push(observation);previousText=observation.text;
  }
  const live=await runtime();assert(live.tick>start.tick);
  if(cycle===0||cycle===38)writeFileSync(out+'/live-'+cycle+'.png',(await win.webContents.capturePage()).toPNG());
  await click('.titlebar-run button[title="停止"]');await wait("!document.querySelector('[data-game-ui]') && [...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");
  await wait("(async()=>{const r=await window.aiGameStudio.workspace.snapshot();return r.ok&&r.value.runtime.status==='stopped';})()");
  assert.equal(await ui('current'),null);
  const stale=await js('(async()=>window.aiGameStudio.workspace.nativeUiResource('+JSON.stringify(root)+','+JSON.stringify(current.token)+','+JSON.stringify(current.font.id)+'))()');assert.equal(stale.ok,false);
  const weak=await js('window.r16UiRetentionSnapshot()');assert.equal(weak.cycle,cycle);assert.equal(weak.groups.sentinel.alive,1);
  for(const kind of ['view','resources','surface','glyph-cache','image-bitmap','glyph-bitmap','dom-canvas']){
   const group=weak.groups[kind];assert(group&&group.created>(previousGroups[kind]?.created??0),kind);assert.equal(group.created,group.alive+group.collected);assert.equal(group.storageBytes,0);
  }
  for(const owner of weak.owners){const w=owner.work;assert(w.closed);assert.equal(w.sequence,null);assert.equal(w.input.pending,0);assert.equal(w.surface.nodes+w.surface.spareNodes+w.surface.glyphs.entries+w.surface.glyphs.bytes+w.surface.glyphs.leases+w.surface.glyphs.measurementPixels,0);assert(w.resources.closed);assert.equal(w.resources.images+w.resources.decodedBytes+w.resources.sharedFont.registeredOwners,0);assert.equal(w.resources.sharedFont.entries,1);assert.equal(w.resources.fontRegistered,false);}
  previousGroups=weak.groups;
  const row={cycle,dpi,token:current.token,startTick:start.tick,lastTick:live.tick,texts,stale,weak,heap:await win.webContents.debugger.sendCommand('Runtime.getHeapUsage'),dom:await win.webContents.debugger.sendCommand('Memory.getDOMCounters'),processes:app.getAppMetrics()};
  cycles.push(row);write('cycles',cycles);console.log(JSON.stringify({cycle,view:weak.groups.view,heapUsed:row.heap.usedSize}));
 }
}catch(error){failure=String(error.stack??error);if(win){write('failure-dom',await js('document.body.innerText').catch(String));writeFileSync(out+'/failure.png',(await win.webContents.capturePage()).toPNG());}}
finally{
 try{await js('(async()=>{await window.aiGameStudio.workspace.execute("runtime.stop",{});await window.aiGameStudio.projects.close();})()');}catch(error){errors.push(String(error));}
 write('result',{status:failure?'FAIL':'PASS',failure,cycles:cycles.length,errors,versions:process.versions,instrumented:true,qualification:'NOT_RUN',formalAdmission:false});
 win?.destroy();app.exit(failure?1:0);
}}
app.on('browser-window-created',(_event,w)=>{win=w;w.webContents.once('did-finish-load',()=>{w.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`);artifacts.push(entry);
await runEngineGate('R16','r16-game-ui-audio/1','workbench-ui-retention','BASELINE',[{id:'complete-workbench-ui-only-39-cycles',async run(){
 const env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[entry],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;
 child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>{stderr+=b;});
 const timer=setTimeout(()=>{timedOut=true;child.kill();},900000);const exit=await new Promise((r,j)=>{child.once('close',r);child.once('error',j);}).finally(()=>clearTimeout(timer));
 writeFileSync(join(out,'process.json'),JSON.stringify({exit,timedOut,stdout,stderr},null,2));
 for(const name of readdirSync(out))if(/\.(json|png)$/u.test(name))artifacts.push(join(out,name));
 const result=readJson(join(out,'result.json'));assert.equal(exit,0,JSON.stringify(result));assert(!timedOut);assert.equal(result.status,'PASS');assert.equal(result.cycles,39);assert.equal(readJson(join(out,'cycles.json')).length,39);
 return{receipt:join(out,'result.json'),cycles:39,observedChangedTexts:468,scope:'Instrumented complete Workbench UI-only weak retention observation; not memory qualification'};
}}],[...inputs],()=>artifacts);
console.log(JSON.stringify({raw:out}));
