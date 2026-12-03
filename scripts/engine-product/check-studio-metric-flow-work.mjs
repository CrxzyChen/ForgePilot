import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const out=mkdtempSync(resolve('artifacts/engine-product/N08/metric-flow-work-'));
const contractPath=resolve('docs/development/contracts/N08-STUDIO-METRIC-FLOW-WORK.json');
const contract=JSON.parse(readFileSync(contractPath,'utf8'));
const candidatePath=resolve(contract.candidate),candidate=JSON.parse(readFileSync(candidatePath,'utf8'));
const baselinePath=resolve(contract.baseline),baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(hashFile(baseline.source),baseline.sha256);assert.equal(hashFile(baseline.snapshot),baseline.sha256);
const helperBase=resolve('scripts/engine-product/studio-native-memory-attribution.mjs');
const helperOriginal=readFileSync(helperBase,'utf8'),before='[6, 7, 8, 18, 19, 20, 36, 37, 38]';
assert.equal(helperOriginal.split(before).length,2);
const helperSource=helperOriginal.replace(before,'[0]');assert.equal(helperSource.replace('[0]',before),helperOriginal);
const helper=join(out,'memory.mjs');writeFileSync(helper,helperSource);
writeFileSync(join(out,'helper-method.json'),JSON.stringify({original:helperBase,originalSha256:hashFile(helperBase),before,after:'[0]',generatedSha256:hashFile(helper),qualification:'NOT_RUN'},null,2));
copyFileSync(baseline.source,join(out,'styles.css'));
writeFileSync(join(out,'index.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css"><style>body{margin:0;padding:24px;background:#090b10}.runtime-summary-grid{width:900px}</style><div class="runtime-summary-grid"><article><small>Tick</small><strong>0</strong></article><article><small>权威状态哈希</small><code>—</code></article><article><small>脚本内存</small><strong>—</strong></article><article><small>Events</small><strong>0</strong></article></div>`);
function exercise(){
 const root=document.querySelector('.runtime-summary-grid'),values=[...root.querySelectorAll('article strong,article code')];let checksum=0;
 for(let i=1;i<=120;i++){
  const texts=[String(i),String(i).padStart(16,'0'),(i/10).toFixed(1)+' KiB',String(i*2)];
  values.forEach((node,index)=>{node.textContent=texts[index];});checksum+=root.offsetHeight;
 }
 return{updates:120,checksum};
}
const main=join(out,'main.mjs');
writeFileSync(main,`import assert from 'node:assert/strict';import {app,BrowserWindow} from 'electron';import {mkdirSync,writeFileSync} from 'node:fs';import {startStudioNativeMemoryAttribution} from ${JSON.stringify(pathToFileURL(helper).href)};
const root=${JSON.stringify(out)},mode=process.argv[2],index=process.argv[3],out=root+'/arm-'+index;mkdirSync(out);app.setPath('userData',out+'/user');
app.whenReady().then(async()=>{let win,result,observer;try{
 win=new BrowserWindow({show:false,width:1050,height:300,webPreferences:{contextIsolation:true,nodeIntegration:false}});await win.loadFile(root+'/index.html');
 const port=win.webContents.debugger;port.attach('1.3');const js=s=>win.webContents.executeJavaScript(s);
 await port.sendCommand('Emulation.setDeviceMetricsOverride',{width:1050,height:300,deviceScaleFactor:1.5,mobile:false});
 if(mode==='flow')await js('(()=>{const s=document.createElement("style");s.textContent='+JSON.stringify(${JSON.stringify(candidate.selectedCss)})+';document.head.appendChild(s);for(const article of document.querySelectorAll("article")){const box=document.createElement("div");box.className="runtime-summary-content";box.append(...article.childNodes);article.appendChild(box);}})()');
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await port.sendCommand('Performance.enable');
 const metrics=async()=>Object.fromEntries((await port.sendCommand('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]));
 const before=await metrics(),work=await js('('+${JSON.stringify(exercise.toString())}+')()'),after=await metrics();
 const layoutCount=after.LayoutCount-before.LayoutCount;assert.equal(layoutCount,120);assert.equal(work.updates,120);
 await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const geometry=await js('[...document.querySelectorAll("article,article small,article strong,article code")].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,text:e.textContent,rect:[r.x,r.y,r.width,r.height]}})');
 const grids=await js('[...document.querySelectorAll(".runtime-summary-grid,article,.runtime-summary-content")].filter(e=>getComputedStyle(e).display==="grid").length');assert.equal(grids,mode==='flow'?1:5);
 const image=await win.webContents.capturePage();writeFileSync(out+'/final.png',image.toPNG());writeFileSync(out+'/final.bgra',image.toBitmap());
 observer=startStudioNativeMemoryAttribution(out,win.webContents,()=>app.getAppMetrics());await observer.boundary(0);const attribution=await observer.stop();observer=undefined;assert.equal(attribution.status,'COLLECTED_DIAGNOSTIC');
 result={status:'PASS',mode,index,rendererPid:win.webContents.getOSProcessId(),work,layoutCount,layoutSeconds:after.LayoutDuration-before.LayoutDuration,metrics:{before,after},grids,geometry,size:image.getSize(),versions:process.versions};
}catch(error){result={status:'FAIL',mode,index,error:String(error.stack??error)};}finally{if(observer)await observer.stop();writeFileSync(out+'/receipt.json',JSON.stringify(result,null,2));win?.destroy();app.exit(result.status==='PASS'?0:1);}});`);
const electron=createRequire(import.meta.url)('electron');
await runEngineGate('N08','engine-product-development/1','studio-metric-flow-work','FORCED_LAYOUT_DIAGNOSTIC_NOT_QUALIFICATION',[{
 id:'four-fresh-renderers-fixed-layout-work-pixels-and-native-types',async run(){
  const rows=[];
  for(const [index,mode] of ['grid','flow','flow','grid'].entries()){
   const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
   const child=spawn(electron,[main,mode,String(index)],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stderr='',timedOut=false;
   child.stderr.on('data',b=>{stderr+=b;});const timer=setTimeout(()=>{timedOut=true;child.kill();},45000);
   const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
   const arm=join(out,'arm-'+index),receipt=JSON.parse(readFileSync(join(arm,'receipt.json'),'utf8'));
   writeFileSync(join(arm,'process.json'),JSON.stringify({exit,timedOut,stderr}));assert.equal(timedOut,false);assert.equal(exit,0,JSON.stringify(receipt));assert.equal(receipt.status,'PASS');
   const attribution=JSON.parse(readFileSync(join(arm,'native-memory-attribution.json'),'utf8'));assert.equal(attribution.status,'COLLECTED_DIAGNOSTIC');assert.equal(attribution.rows.length,1);
   const sample=attribution.rows[0];assert.equal(sample.status,'SEALED');assert.equal(sample.forcedGc,false);
   const trace=JSON.parse(readFileSync(join(arm,'native-memory-0-trace.json'),'utf8'));
   const events=trace.traceEvents.filter(e=>e.args?.dumps?.allocators),groups=new Set(events.map(e=>e.ts+':'+e.id));assert.equal(groups.size,1);
   for(const role of ['Browser','Tab','GPU']){const owners=sample.metrics.filter(m=>m.type===role);assert.equal(owners.length,1);assert(events.some(e=>e.pid===owners[0].pid));if(role==='Tab')assert.equal(owners[0].pid,receipt.rendererPid);}
   const types={};
   for(const event of events.filter(e=>e.pid===receipt.rendererPid))for(const [name,node] of Object.entries(event.args.dumps.allocators)){
    const match=name.match(/\/pages\/page_[^/]+\/types\/(blink::(?:GridSizingTrackCollection|GridItemData|GridLayoutTree|LogicalLineItems)) \(0x[0-9a-f]+\)$/u);if(!match)continue;
    const attrs=node.attrs,value=types[match[1]]??={bytes:0,count:0};assert.equal(attrs.allocated_objects_size.units,'bytes');assert.equal(attrs.object_count.units,'objects');value.bytes+=parseInt(attrs.allocated_objects_size.value,16);value.count+=parseInt(attrs.object_count.value,16);
   }
   assert(types['blink::GridSizingTrackCollection']);
   rows.push({...receipt,types,heap:sample.heap,dom:sample.dom,processMetrics:sample.metrics});
  }
  for(let i=1;i<rows.length;i++){
   assert.deepEqual(rows[i].geometry,rows[0].geometry);assert.deepEqual(rows[i].size,rows[0].size);
   assert(readFileSync(join(out,'arm-'+i,'final.bgra')).equals(readFileSync(join(out,'arm-0','final.bgra'))));
  }
  const path=join(out,'comparison.json');writeFileSync(path,JSON.stringify({status:'OBSERVED_DIAGNOSTIC',rows,qualification:'NOT_RUN',limitations:['Selected managed-heap types include natural-GC variation. Do not sum allocator views or interpret forced-layout timing as ordinary frame qualification.']},null,2));
  return{comparison:path,rows:rows.map(({mode,layoutCount,layoutSeconds,grids,types})=>({mode,layoutCount,layoutSeconds,grids,types})),qualification:'NOT_RUN'};
 }
}], [process.argv[1],contractPath,candidatePath,baselinePath,baseline.source,baseline.snapshot,helperBase,helper,join(out,'helper-method.json'),main,electron,join(out,'index.html')],
()=>readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()&&!e.parentPath.includes('user')).map(e=>join(e.parentPath,e.name)));
console.log(JSON.stringify({raw:out}));
