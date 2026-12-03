import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';
const dir = temporaryFixture('p42-cage-ui');
const evidence = evidenceRun('p42-cage-ui');
const path = (p: string) => JSON.stringify(resolve(p).replaceAll('\\', '/'));
writeFileSync(
  join(dir, 'index.html'),
  '<html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>',
);
writeFileSync(
  join(dir, 'fixture.tsx'),
  `
import React from 'react';import {createRoot} from 'react-dom/client';
import {ControlCageOverlay} from ${path('studio/electron/renderer/ControlCageOverlay.tsx')};
import {buildModelGeometry} from ${path('studio/model/model-geometry.ts')};
import {applyModelOperations} from ${path('studio/model/model-commands.ts')};
import ${path('studio/electron/renderer/styles.css')};
const mesh={schemaVersion:'1.0.0',vertices:[{id:'vertex:a',position:[0,0,0]},{id:'vertex:b',position:[1,0,0]},{id:'vertex:c',position:[0,1,0]}],edges:[{id:'edge:ab',vertices:['vertex:a','vertex:b']},{id:'edge:bc',vertices:['vertex:b','vertex:c']},{id:'edge:ca',vertices:['vertex:c','vertex:a']}],faces:[{id:'face:a',vertices:['vertex:a','vertex:b','vertex:c'],edges:['edge:ab','edge:bc','edge:ca']}]};
const back=structuredClone(mesh);const suffix=id=>id+'-back';mesh.vertices.push(...back.vertices.map(v=>({id:suffix(v.id),position:[v.position[0]*1.2,v.position[1]*1.2,-1]})));mesh.edges.push(...back.edges.map(e=>({id:suffix(e.id),vertices:e.vertices.map(suffix)})));mesh.faces.push(...back.faces.map(f=>({id:suffix(f.id),vertices:f.vertices.map(suffix),edges:f.edges.map(suffix)})));
window.source=JSON.stringify({schemaVersion:'1.1.0',generatorVersion:'forgepilot-static-2',modelId:'model:test',name:'test',units:'meters',coordinateSystem:'right-handed-y-up',parameters:[],materials:[{id:'material:clay',name:'clay',baseColor:[.5,.5,.5,1]}],parts:[{id:'part:mesh',name:'mesh',parentId:null,materialId:'material:clay',geometry:{kind:'controlMesh',mesh},transform:{translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]}}]});window.calls=[];
const originalSource=window.source;const root=createRoot(document.getElementById('root'));
const render=()=>root.render(<div style={{position:'relative',width:600,height:350}}><ControlCageOverlay source={window.source} partId="part:mesh" view={{camera:{target:[0,0,0],distance:5,yaw:0,pitch:0},width:600,height:350}} disabled={false} onCommit={async (operations,source)=>{window.calls.push({operations,source});return false;}}/></div>);
window.renderDense=count=>{
 const recipe=JSON.parse(originalSource);const mesh={schemaVersion:'1.0.0',vertices:[{id:'vertex:center',position:[0,0,0]}],edges:[],faces:[]};
 for(let i=0;i<count-1;i++){const angle=i*2*Math.PI/(count-1),next=(i+1)%(count-1);mesh.vertices.push({id:'vertex:ring-'+i,position:[Math.cos(angle),Math.sin(angle),0]});mesh.edges.push({id:'edge:spoke-'+i,vertices:['vertex:center','vertex:ring-'+i]},{id:'edge:ring-'+i,vertices:['vertex:ring-'+i,'vertex:ring-'+next]});mesh.faces.push({id:'face:fan-'+i,vertices:['vertex:center','vertex:ring-'+i,'vertex:ring-'+next],edges:['edge:spoke-'+i,'edge:ring-'+i,'edge:spoke-'+next]});}
 recipe.parts[0].geometry.mesh=mesh;window.source=JSON.stringify(recipe);buildModelGeometry(window.source);render();return count;
};
window.editDense=()=>{window.source=applyModelOperations(window.source,[{kind:'mesh.vertices.set',partId:'part:mesh',vertices:[{id:'vertex:center',position:[0,0,.1]}]}]);buildModelGeometry(window.source);render();return JSON.parse(window.source).parts[0].geometry.mesh.vertices[0].position;};
window.restoreSmall=()=>{window.source=originalSource;render();};render();
`,
);
await build({
  configFile: false,
  root: dir,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(dir, 'dist') },
});
writeFileSync(
  join(dir, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os');app.setPath('userData',${JSON.stringify(join(dir, 'profile'))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));app.whenReady().then(async()=>{const w=new BrowserWindow({width:960,height:640,show:false,webPreferences:{backgroundThrottling:false}});try{
await w.loadFile(${JSON.stringify(join(dir, 'dist/index.html'))});const run=s=>w.webContents.executeJavaScript(s);
for(let i=0;i<100;i++){if(await run('!!document.querySelector("button")'))break;await delay(20);}
w.showInactive();
await run('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))');
let held=false;const move=(x,y)=>w.webContents.sendInputEvent({type:'mouseMove',x,y,modifiers:held?['leftButtonDown']:[]});const down=(x,y)=>{held=true;w.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});};const up=(x,y)=>{held=false;w.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});};
const center=await run('(()=>{const r=document.querySelector("button").getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()');
await run('window.trace=[];["pointerdown","pointermove","pointerup","lostpointercapture","keydown"].forEach(type=>document.addEventListener(type,e=>window.trace.push({type,key:e.key,x:e.clientX,target:e.target.getAttribute("aria-label")}),true))');
move(center.x,center.y);await delay(40);down(center.x,center.y);await delay(40);move(center.x+40,center.y);await delay(80);
assert((await run('document.querySelector("button").getBoundingClientRect().x'))>center.x+15,'control follows drag');
w.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});up(center.x+40,center.y);await delay(40);assert.equal(await run('window.calls.length'),0);
move(center.x,center.y);await delay(40);down(center.x,center.y);await delay(40);move(center.x+40,center.y);await delay(40);up(center.x+40,center.y);await delay(80);
assert.equal(await run('window.calls.length'),1,JSON.stringify(await run('({trace:window.trace,text:document.body.textContent})')));assert.equal(await run('window.calls[0].source===window.source'),true);
const op=await run('window.calls[0].operations[0]');assert.equal(op.kind,'mesh.vertices.set');assert.equal(op.vertices[0].id,'vertex:a');assert(op.vertices[0].position[0]>0);
assert((await run('document.body.textContent')).includes('顶点未应用'));
await run('document.querySelector("button").focus()');w.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await delay(50);
assert.equal(await run('window.calls.length'),2);const small=await run('window.calls[1].operations[0].vertices[0].position[0]');assert(small>0);
await run('document.querySelector("button").focus()');w.webContents.sendInputEvent({type:'keyDown',keyCode:'Right',modifiers:['shift']});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await delay(50);
assert.equal(await run('window.calls.length'),3);const large=await run('window.calls[2].operations[0].vertices[0].position[0]');assert(Math.abs(large-small*10)<1e-12);
for(const zoom of [1,1.5]){w.webContents.setZoomFactor(zoom);await delay(100);assert.equal(await run('document.querySelectorAll(".control-cage-vertex").length'),6);assert.equal(await run('document.querySelector("svg").getBoundingClientRect().width'),600);assert(await run('document.querySelector("output").getBoundingClientRect().bottom<=innerHeight'));fs.writeFileSync(${JSON.stringify(evidence)}+'/cage-'+zoom+'.png',(await w.webContents.capturePage()).toPNG());}
// Real React overlay at the inclusive 2,000-point limit and immediately above it.
// The mesh is schema/build validated, not an invalid array padded with loose vertices.
w.webContents.setZoomFactor(1);await run('window.renderDense(2000)');await delay(150);
assert.equal(await run('document.querySelectorAll(".control-cage-vertex").length'),2000);
assert.equal(await run('document.querySelectorAll(".control-cage-wire").length'),1,'vertex-mode decorative edges must be batched without per-edge DOM');
assert.equal(await run('document.querySelectorAll("svg line, svg g").length'),0);
assert.equal(await run('(document.querySelector(".control-cage-wire").getAttribute("d").match(/M/g)||[]).length'),3998,'batch retains every source edge');
await delay(150);
w.webContents.debugger.attach('1.3');await w.webContents.debugger.sendCommand('Performance.enable');
const metrics=async()=>Object.fromEntries((await w.webContents.debugger.sendCommand('Performance.getMetrics')).metrics.map(item=>[item.name,item.value]));
for(const count of [6,2000]){
await run(count===6?'window.restoreSmall()':'window.renderDense(2000)');await delay(100);
const denseCenter=await run('(()=>{const r=document.querySelector("button").getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()');
await run('window.frameSamples=[];window.positionSamples=[];window.sampleListener=event=>{if(!(event.buttons&1))return;const start=performance.now(),expected=event.clientX;let frame=1;requestAnimationFrame(()=>{window.frameSamples.push(performance.now()-start);function observe(){const bounds=document.querySelector("button").getBoundingClientRect(),x=bounds.x+bounds.width/2;if(Math.abs(x-expected)<=1)window.positionSamples.push({elapsedMs:performance.now()-start,errorPx:Math.abs(x-expected),frame});else if(performance.now()-start<1500){frame++;requestAnimationFrame(observe);}}observe();});};document.addEventListener("pointermove",window.sampleListener,true)');
move(denseCenter.x,denseCenter.y);await delay(40);down(denseCenter.x,denseCenter.y);await delay(40);
const inputRoundTrips=[],rendererWork=[];for(let i=1;i<=20;i++){const before=await run('window.positionSamples.length'),baseline=await metrics(),start=performance.now();move(denseCenter.x+i*2,denseCenter.y);await run('new Promise((resolve,reject)=>{const end=performance.now()+2000;function poll(){if(window.positionSamples.length>'+before+')resolve();else if(performance.now()>end)reject(new Error("Control position timed out"));else setTimeout(poll,5);}poll();})');inputRoundTrips.push(performance.now()-start);const after=await metrics();rendererWork.push(Object.fromEntries(['LayoutDuration','RecalcStyleDuration','ScriptDuration','TaskDuration'].map(name=>[name+'Ms',1000*(after[name]-baseline[name])])));}
await delay(50);const samples=await run('window.frameSamples');assert(samples.length>=10,'capture actual held-pointer samples: '+JSON.stringify(samples));assert(samples.every(value=>Number.isFinite(value)&&value>=0));
const positions=await run('window.positionSamples');assert.equal(positions.length,20,'every requested control position must reach layout at a frame boundary');await run('document.removeEventListener("pointermove",window.sampleListener,true)');
assert(positions.every(sample=>sample.frame===1),'bounded cage coordinates must update by the first animation frame, without waiting for a surface build');
assert((await run('document.querySelector("button").getBoundingClientRect().x'))>denseCenter.x+15,'dense cage follows pointer');
w.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});up(denseCenter.x+40,denseCenter.y);await delay(40);assert.equal(await run('window.calls.length'),3);
const sorted=[...samples].sort((a,b)=>a-b);fs.writeFileSync(${JSON.stringify(evidence)}+'/input-sampling-'+count+'.json',JSON.stringify({measurement:'20 serialized moves; capture handler to rAF and verified control layout at frame boundary plus main-process round trip; not GPU presentation, continuous-drag throughput or full Studio FPS',vertices:count,faces:count===6?2:1999,requestedMoves:20,sampleCount:samples.length,samplesMs:samples,positionSamples:positions,inputRoundTripsMs:inputRoundTrips,rendererWork,p50Ms:sorted[Math.floor(sorted.length*.5)],p95Ms:sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.95))],maxMs:sorted.at(-1),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,memoryBytes:os.totalmem(),platform:process.platform,arch:process.arch,versions:process.versions,gpu:app.getGPUFeatureStatus(),window:{width:960,height:640,zoom:1}},null,2));
}w.webContents.debugger.detach();
await run('window.renderDense(2001)');await delay(100);
assert.equal(await run('document.querySelectorAll(".control-cage-vertex").length'),0);
assert.equal(await run('document.querySelectorAll("canvas.dense-control-cage").length'),1);
const beforeDense=await run('window.source');move(center.x,center.y);down(center.x,center.y);up(center.x,center.y);await delay(40);
assert.equal(await run('window.source'),beforeDense);assert.equal(await run('window.calls.length'),3);
move(center.x,center.y);down(center.x,center.y);move(center.x+12,center.y);up(center.x+12,center.y);await delay(80);
assert.equal(await run('window.calls.length'),4);
assert.equal(await run('window.calls.at(-1).operations[0].vertices[0].id'),'vertex:center');
// Dense and small viewport paths use the same semantic geometry commands.
assert.deepEqual(await run('window.editDense()'),[0,0,.1]);await delay(50);
assert.equal(await run('document.querySelectorAll(".control-cage-vertex").length'),0);
for(const zoom of [1,1.5]){w.webContents.setZoomFactor(zoom);await delay(70);assert(await run('(()=>{const r=document.querySelector("output").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;})()'));fs.writeFileSync(${JSON.stringify(evidence)}+'/dense-'+zoom+'.png',(await w.webContents.capturePage()).toPNG());}
await run('window.restoreSmall()');await delay(80);assert.equal(await run('document.querySelectorAll(".control-cage-vertex").length'),6);assert(!(await run('document.body.textContent')).includes('超过 2000'));
await run('document.querySelector("button").focus()');w.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});w.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await delay(50);assert.equal(await run('window.calls.length'),5);
console.log(JSON.stringify({gate:'P42 native control vertex drag',result:'passed',cancellation:true,semanticCommit:true,staleSourceBound:true,failureFeedback:true,denseCutoff2000And2001:true,semanticEditAboveCutoff:true,smallCageRecovery:true}));w.destroy();app.exit(0);
}catch(e){console.error(e);w.destroy();app.exit(1);}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(dir, 'runner.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(result.stdout);
console.log(JSON.stringify({ evidence }));
