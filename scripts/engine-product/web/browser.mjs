// Real Chromium, isolated profile, ordinary offline package. No autoplay bypass,
// injected gameplay implementation, relaxed sandbox or native capability mocks.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,join,extname,sep} from 'node:path';
const [packageArg,attempt,browserArg]=process.argv.slice(2),root=resolve(packageArg),out=resolve('artifacts/engine-product/N13',`web-browser-${attempt}`);
mkdirSync(out);const profile=join(out,'profile');mkdirSync(profile);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const write=(name,value)=>writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n');
const requests=[],events=[],cases=[];
const digest=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(readFileSync(join(root,'integrity.json')));
const inputs=Object.fromEntries([...Object.keys(manifest.files),'service-worker.mjs','integrity.json'].map(p=>[p,digest(readFileSync(join(root,p)))]));
const scriptSha256=digest(readFileSync(new URL(import.meta.url)));
for(const [p,h]of Object.entries(manifest.files))assert.equal(inputs[p],h);
write('source-binding.json',{root,identity:manifest.identity,inputs,scriptSha256});
const server=createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname),path=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!path.startsWith(root+sep)||!existsSync(path)){res.writeHead(404);res.end();return;}
  const bytes=readFileSync(path);requests.push({url:req.url,bytes:bytes.length,sha256:digest(bytes)});
  res.writeHead(200,{'Content-Type':({'.wasm':'application/wasm','.mjs':'text/javascript','.html':'text/html','.json':'application/json'})[extname(path)]??'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);
});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url=`http://127.0.0.1:${server.address().port}/`;
const browser=spawn(browserArg??'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[`--user-data-dir=${profile}`,'--remote-debugging-port=0','--no-first-run','--no-default-browser-check','--disable-background-networking','--window-size=900,700',url],{stdio:'ignore',windowsHide:true});
let ws,session,id=0,closed=false;const replies=new Map();
const call=(method,params={},sessionId=session)=>new Promise((resolve,reject)=>{
  const n=++id,timer=setTimeout(()=>{replies.delete(n);reject(Error('CDP_TIMEOUT '+method))},20000);replies.set(n,{resolve:v=>{clearTimeout(timer);resolve(v)},reject:e=>{clearTimeout(timer);reject(e)}});ws.send(JSON.stringify({id:n,method,params,...(sessionId?{sessionId}:{})}));
});
const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value};
const until=async(fn,ms=20000)=>{const start=Date.now();while(Date.now()-start<ms){const v=await fn();if(v)return v;await delay(100)}throw Error('BROWSER_CONDITION_TIMEOUT')};
try{
  await until(()=>existsSync(join(profile,'DevToolsActivePort')));
  const [port,path]=readFileSync(join(profile,'DevToolsActivePort'),'utf8').trim().split(/\r?\n/u);ws=new WebSocket(`ws://127.0.0.1:${port}${path}`);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){const p=replies.get(m.id);replies.delete(m.id);if(p)m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else events.push(m);};
  const info=await call('Browser.getVersion',{},null);write('browser.json',info);
  const targets=await call('Target.getTargets',{},null);const target=targets.targetInfos.find(t=>t.type==='page'&&t.url.startsWith(url));assert(target);
  session=(await call('Target.attachToTarget',{targetId:target.targetId,flatten:true},null)).sessionId;
  await call('Runtime.enable');await call('Page.enable');await call('Network.enable');await call('Page.bringToFront');
  await until(()=>evaluate('globalThis.gamePlayer && document.querySelector("#status").textContent.includes("已就绪")'));
  let state=await evaluate('gamePlayer.observe()');write('startup.json',state);assert(!state.failure&&!state.session.failed&&state.canvas.frames>0);cases.push({name:'ordinary-startup',status:'PASS',state});
  const pixel=()=>evaluate('Array.from(document.querySelector("canvas").getContext("2d").getImageData(160,120,1,1).data)');assert.deepEqual(await pixel(),[73,205,221,255]);cases.push({name:'actual-canvas-pixel',status:'PASS'});
  const shown=await call('Page.captureScreenshot',{format:'png'});writeFileSync(join(out,'running.png'),Buffer.from(shown.data,'base64'));
  const rect=await evaluate('(()=>{const r=document.querySelector("#start").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...rect,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...rect,button:'left',clickCount:1});
  await until(async()=> (await evaluate('gamePlayer.observe()')).audio.state==='running');cases.push({name:'trusted-browser-audio-unlock',status:'PASS',scope:'Actual AudioContext authorization; game PCM playback explicitly unsupported'});
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await delay(400);await call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await delay(100);
  assert.notDeepEqual(await pixel(),[73,205,221,255]);cases.push({name:'trusted-keyboard-through-quickjs',status:'PASS'});
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'s',code:'KeyS',windowsVirtualKeyCode:83});
  await until(async()=>{const v=(await evaluate('gamePlayer.observe()')).session;return v.storageReceipt?.slot==='sdk'&&v.storageReceipt.outcome.status==='saved'});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'s',code:'KeyS',windowsVirtualKeyCode:83});await delay(100);
  const sdkSave=(await evaluate('gamePlayer.observe()')).session.storageReceipt;
  const sdkImage=await evaluate('document.querySelector("canvas").toDataURL()');
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await delay(300);await call('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await delay(80);
  assert.notEqual(await evaluate('document.querySelector("canvas").toDataURL()'),sdkImage);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'l',code:'KeyL',windowsVirtualKeyCode:76});
  await until(async()=>{const v=(await evaluate('gamePlayer.observe()')).session;return v.generation===2&&v.storageReceipt?.outcome.status==='loaded'});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'l',code:'KeyL',windowsVirtualKeyCode:76});
  await until(async()=>await evaluate('document.querySelector("canvas").toDataURL()')===sdkImage);
  cases.push({name:'trusted-sdk-save-load-restores-authority-and-frame',status:'PASS',saved:sdkSave});
  const background=(await call('Target.createTarget',{url:'about:blank'},null)).targetId;await call('Target.activateTarget',{targetId:background},null);await until(async()=>await evaluate('document.hidden')&&(await evaluate('gamePlayer.observe()')).session.blocked);
  const backgroundTick=(await evaluate('gamePlayer.observe()')).session.tick;await delay(300);assert.equal((await evaluate('gamePlayer.observe()')).session.tick,backgroundTick);
  await call('Target.activateTarget',{targetId:target.targetId},null);await call('Page.bringToFront');await until(async()=>(await evaluate('gamePlayer.observe()')).session.tick>backgroundTick);await call('Target.closeTarget',{targetId:background},null);cases.push({name:'actual-tab-background-stops-and-resumes-ticks',status:'PASS',backgroundTick});
  await evaluate('gamePlayer.request({op:"pause"})');const paused=(await evaluate('gamePlayer.observe()')).session.tick;await delay(200);assert.equal((await evaluate('gamePlayer.observe()')).session.tick,paused);cases.push({name:'manual-pause',status:'PASS',tick:paused});
  const other=(await call('Target.createTarget',{url:'about:blank'},null)).targetId;await call('Target.activateTarget',{targetId:other},null);await until(()=>evaluate('document.hidden'));
  assert((await evaluate('gamePlayer.observe()')).session.blocked);await call('Target.activateTarget',{targetId:target.targetId},null);await call('Page.bringToFront');await until(()=>evaluate('!document.hidden'));
  state=await evaluate('gamePlayer.observe()');assert(state.session.paused&&!state.session.blocked&&state.session.tick===paused);await call('Target.closeTarget',{targetId:other},null);cases.push({name:'actual-tab-background-manual-pause-preserved',status:'PASS'});
  await evaluate('gamePlayer.request({op:"save",slot:"browser"})');await until(async()=>!(await evaluate('gamePlayer.observe()')).session.pendingStorage);cases.push({name:'indexeddb-save-commit',status:'PASS',tick:paused});
  state=await evaluate('gamePlayer.observe()');assert.equal(state.session.storageReceipt.outcome.status,'saved');
  for(let i=0;i<6;i++){await evaluate(`gamePlayer.request({op:'save',slot:'quota${i}'})`);await until(async()=>!(await evaluate('gamePlayer.observe()')).session.pendingStorage);assert.equal((await evaluate('gamePlayer.observe()')).session.storageReceipt.outcome.status,'saved');}
  await evaluate("gamePlayer.request({op:'save',slot:'quota-rejected'})");await until(async()=>!(await evaluate('gamePlayer.observe()')).session.pendingStorage);state=await evaluate('gamePlayer.observe()');assert.equal(state.session.storageReceipt.outcome.code,'WEB_STORAGE_QUOTA');assert.equal(state.session.tick,paused);cases.push({name:'actual-provider-quota-abort-preserves-authority',status:'PASS',scope:'Real IndexedDB transaction enforces eight-slot provider quota; not physical browser disk exhaustion'});
  await call('Page.reload');await until(()=>evaluate('globalThis.gamePlayer && document.querySelector("#status").textContent.includes("已就绪")'));
  await evaluate('gamePlayer.request({op:"pause"})');await evaluate('gamePlayer.request({op:"load",slot:"browser"})');await until(async()=>!(await evaluate('gamePlayer.observe()')).session.pendingStorage);
  state=await evaluate('gamePlayer.observe()');assert.equal(state.session.tick,paused);assert.equal(state.session.generation,2);cases.push({name:'refresh-restores-same-origin-prior-save',status:'PASS',state});
  await until(()=>evaluate('!!navigator.serviceWorker.controller'));
  await call('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});await call('Page.reload');await until(()=>evaluate('globalThis.gamePlayer && document.querySelector("#status").textContent.includes("已就绪")'));
  state=await evaluate('gamePlayer.observe()');assert(state.canvas.frames>0&&!state.failure);cases.push({name:'offline-package-reload',status:'PASS'});await call('Network.emulateNetworkConditions',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  const retired=await evaluate('gamePlayer.close()');assert(retired.closed&&retired.session.closed&&retired.canvas.closed&&retired.audio.closed&&retired.session.rectangles===0);cases.push({name:'all-owner-retirement',status:'PASS',retired});
  const screenshot=await call('Page.captureScreenshot',{format:'png'});writeFileSync(join(out,'closed.png'),Buffer.from(screenshot.data,'base64'));
  for(const [p,h]of Object.entries(inputs))assert.equal(digest(readFileSync(join(root,p))),h);
  assert.equal(digest(readFileSync(new URL(import.meta.url))),scriptSha256);
  write('result.json',{status:'PASS',root,packageIdentity:manifest.identity,sourceBindingSha256:digest(readFileSync(join(out,'source-binding.json'))),scriptSha256,sourcesUnchanged:true,url,info,cases,scope:'Bounded actual Chromium ordinary package; no performance/device qualification.'});
}catch(error){write('failure.json',{status:'FAIL',error:String(error),stack:error.stack,cases});if(ws&&session){try{write('failure-page.json',await evaluate('(async()=>({text:document.body.innerText,visibility:document.visibilityState,focused:document.hasFocus(),state:globalThis.gamePlayer?await gamePlayer.observe():null}))()'))}catch{}}throw error;}
finally{write('events.json',events);write('requests.json',requests);if(ws){try{await call('Browser.close',{},null);closed=true}catch{}ws.close();}if(!closed&&browser.exitCode===null)browser.kill();await new Promise(r=>server.close(r));}
