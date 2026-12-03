/** Alternating real Chromium layout work with unchanged status text cadence. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),electron=require('electron');
const parent=resolve('artifacts/engine-product/N08/status-size-containment-trial-EV05fC/result.json'),r=JSON.parse(readFileSync(parent,'utf8'));
assert.equal(r.status,'PIXEL_AND_GEOMETRY_EQUIVALENT');assert.equal(r.cases,48);assert.equal(r.failures.length,0);
for(const[p,h]of Object.entries(r.hashes))assert.equal(hashFile(p),h,p);
const html=resolve('artifacts/engine-product/N08/status-size-containment-trial-EV05fC/index.html');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/status-size-work-')),script=join(out,'main.cjs');
writeFileSync(script,`const{app,BrowserWindow}=require('electron');const fs=require('fs');let w;
app.whenReady().then(async()=>{w=new BrowserWindow({width:1200,height:100,show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});w.webContents.debugger.attach('1.3');const events=[];let finish;
w.webContents.debugger.on('message',(_e,m,p)=>{if(m==='Tracing.dataCollected'){events.push(...p.value);if(events.length>100000)throw Error('TRACE_CAPACITY')}if(m==='Tracing.tracingComplete')finish?.();});
await w.webContents.debugger.sendCommand('Tracing.start',{categories:'-*,devtools.timeline,blink.user_timing',transferMode:'ReportEvents'});
const metadata=await w.webContents.executeJavaScript('('+${JSON.stringify((async()=>{
 const e=document.querySelector('#status'),frame=()=>new Promise(r=>requestAnimationFrame(r));const modes=['control','candidate','candidate','control'];const records=[];
 for(let phase=0;phase<modes.length;phase++){
  e.className='';e.style.width='';e.style.height='';e.replaceChildren(document.createTextNode('running'),document.createTextNode(' · Tick '),document.createTextNode('100'));await frame();
  const b=e.getBoundingClientRect();if(modes[phase]==='candidate'){e.className='trial';e.style.width=b.width+'px';e.style.height=b.height+'px';}await frame();await frame();
  performance.mark('status-work-start:'+phase);
  for(let i=0;i<120;i++){e.lastChild.nodeValue=String(101+i);void e.offsetWidth;}
  await frame();performance.mark('status-work-end:'+phase);records.push({phase,mode:modes[phase],updates:120,initial:{width:b.width,height:b.height},final:{width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}});
 }
 return records;
}).toString())}+')()');
const done=new Promise(r=>finish=r);await w.webContents.debugger.sendCommand('Tracing.end');await done;fs.writeFileSync(${JSON.stringify(join(out,'trace.json'))},JSON.stringify({traceEvents:events}));fs.writeFileSync(${JSON.stringify(join(out,'phases.json'))},JSON.stringify(metadata,null,2));w.destroy();app.quit();}).catch(e=>{fs.writeFileSync(${JSON.stringify(join(out,'error.txt'))},String(e.stack));app.exit(1)});`);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const run=spawnSync(electron,[script],{env,encoding:'utf8',windowsHide:true,timeout:30000});writeFileSync(join(out,'process.json'),JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));assert(!run.error);assert.equal(run.status,0);
const events=JSON.parse(readFileSync(join(out,'trace.json'),'utf8')).traceEvents,phases=JSON.parse(readFileSync(join(out,'phases.json'),'utf8'));
for(const p of phases){const starts=events.filter(e=>e.name==='status-work-start:'+p.phase),ends=events.filter(e=>e.name==='status-work-end:'+p.phase);assert.equal(starts.length,1);assert.equal(ends.length,1);const a=starts[0],b=ends[0];assert(a.ts<b.ts&&a.pid===b.pid&&a.tid===b.tid);const layouts=events.filter(e=>e.name==='Layout'&&e.ph==='X'&&e.pid===a.pid&&e.tid===a.tid&&a.ts<=e.ts&&e.ts+e.dur<=b.ts);p.layoutCount=layouts.length;p.layoutMs=layouts.reduce((s,e)=>s+e.dur/1000,0);p.dirtyObjects=layouts.reduce((s,e)=>s+e.args.beginData.dirtyObjects,0);p.totalObjects=[...new Set(layouts.map(e=>e.args.beginData.totalObjects))];assert.equal(p.layoutCount,120);assert.deepEqual(p.initial,p.final);}
const controls=phases.filter(p=>p.mode==='control'),candidates=phases.filter(p=>p.mode==='candidate'),sum=(ps,key)=>ps.reduce((s,p)=>s+p[key],0),reduced=sum(candidates,'dirtyObjects')<sum(controls,'dirtyObjects');
const result={identity:'n08-status-size-work/1',status:reduced?'DIRTY_LAYOUT_OBJECT_WORK_REDUCED':'NO_PROVEN_LAYOUT_WORK_REDUCTION',qualification:'NOT_RUN',phases,controlDirtyObjects:sum(controls,'dirtyObjects'),candidateDirtyObjects:sum(candidates,'dirtyObjects'),productionChanged:false,limitations:['Isolated footer with120same-text changes and120forced layout reads per arm, no full Studio workload or input qualification.','Layout duration includes tracing overhead; object and layout counts identify work, not end-to-end savings.'],hashes:Object.fromEntries([parent,html,script,join(out,'trace.json'),join(out,'phases.json'),join(out,'process.json'),import.meta.filename].map(p=>[p,hashFile(p)]))};writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({path:join(out,'result.json'),status:result.status,phases}));
