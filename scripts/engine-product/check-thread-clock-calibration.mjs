/** Independent renderer calibration; never changes Studio or attributes GPU time. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import electron from 'electron';
import {runEngineGate} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-THREAD-CLOCK-CALIBRATION.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/thread-clock-calibration-')),files=[];
const save=(name,text)=>{const path=join(out,name);writeFileSync(path,text);files.push(path);return path;};
const html=save('index.html',`<!doctype html><title>Thread clock calibration</title><script>
window.calibrate=()=>{let id=0;const counts={empty:2000,busy:20,blocked:10};
const mark=(id,side,mode)=>{const name='n08-cal:'+id+':'+side;performance.mark(name,{detail:{mode}});performance.clearMarks(name);};
for(const mode of ['empty','busy','blocked'])for(let i=0;i<counts[mode];i++){
 const index=++id;mark(index,'b',mode);
 if(mode==='busy'){const until=performance.now()+10;while(performance.now()<until){};}
 if(mode==='blocked')require('node:child_process').execFileSync(process.execPath,['-e','Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)'],{windowsHide:true,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});
 mark(index,'e',mode);
}return{counts,versions:process.versions};};</script>`);
const raw=join(out,'result.json'),trace=join(out,'trace.json');files.push(raw,trace);
const main=save('main.cjs',`const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out,'user'))});
app.whenReady().then(async()=>{let w;try{w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false,nodeIntegration:true,contextIsolation:false}});await w.loadFile(${JSON.stringify(html)});const d=w.webContents.debugger;d.attach('1.3');
await d.sendCommand('Tracing.start',{categories:'-*,toplevel,blink.user_timing',transferMode:'ReturnAsStream',streamFormat:'json'});
const result=await w.webContents.executeJavaScript('window.calibrate()');let timer;
const done=new Promise((resolve,reject)=>{const listen=(_e,m,p)=>{if(m==='Tracing.tracingComplete'){clearTimeout(timer);d.removeListener('message',listen);resolve(p);}};d.on('message',listen);timer=setTimeout(()=>reject(Error('CALIBRATION_SEAL_TIMEOUT')),15000);});
await d.sendCommand('Tracing.end');const sealed=await done;if(!sealed.stream||sealed.dataLossOccurred)throw Error('CALIBRATION_TRACE_LOST');let bytes=0;fs.writeFileSync(${JSON.stringify(trace)},'');
try{for(;;){const part=await d.sendCommand('IO.read',{handle:sealed.stream,size:1048576});const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;if(bytes>33554432)throw Error('CALIBRATION_TRACE_BOUND');fs.appendFileSync(${JSON.stringify(trace)},data);if(part.eof)break;}}finally{await d.sendCommand('IO.close',{handle:sealed.stream});}
fs.writeFileSync(${JSON.stringify(raw)},JSON.stringify({status:'PASS',...result,bytes,dataLossOccurred:false}));w.destroy();app.exit(0);
}catch(error){fs.writeFileSync(${JSON.stringify(raw)},JSON.stringify({status:'FAIL',error:String(error.stack)}));w?.destroy();app.exit(1);}});`);
function analyze(events){
 const groups={empty:[],busy:[],blocked:[]},pairs=new Map();let owner;
 for(const e of events.filter(e=>e.name?.startsWith('n08-cal:'))){
  const [,id,side]=e.name.split(':'),mode=JSON.parse(e.args.data.detail).mode;
  assert(Object.hasOwn(groups,mode)&&['b','e'].includes(side));assert(Number.isFinite(e.ts)&&Number.isFinite(e.tts));
  const key=e.pid+':'+e.tid;owner??=key;assert.equal(key,owner);
  const pair=pairs.get(id)??{};assert(!pair[side]);pair[side]={...e,mode};pairs.set(id,pair);
 }
 for(const {b,e} of pairs.values()){assert(b&&e&&b.mode===e.mode&&e.ts>=b.ts&&e.tts>=b.tts);groups[b.mode].push({wallMs:(e.ts-b.ts)/1000,threadMs:(e.tts-b.tts)/1000});}
 assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length])),{empty:2000,busy:20,blocked:10});
 return Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,{calls:v.length,wallMs:v.reduce((s,r)=>s+r.wallMs,0),threadMs:v.reduce((s,r)=>s+r.threadMs,0),threadExceedsWall:v.filter(r=>r.threadMs>r.wallMs).length,minSignedGapMs:Math.min(...v.map(r=>r.wallMs-r.threadMs)),rows:v}]));
}
await runEngineGate('N08','engine-product-development/1','thread-clock-calibration','INDEPENDENT_RENDERER_EMPTY_CPU_AND_BLOCKED_CLOCK_BEHAVIOR',[
 {id:'actual-same-electron-thread-clocks-and-malformed-pair-controls',run(){
  const p=spawnSync(electron,[main],{windowsHide:true,encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024});save('process.json',JSON.stringify({exit:p.status,error:p.error?.message,stdout:p.stdout,stderr:p.stderr}));assert(!p.error);assert.equal(p.status,0);
  const r=JSON.parse(readFileSync(raw,'utf8'));assert.equal(r.status,'PASS');assert(!r.dataLossOccurred);
  const events=JSON.parse(readFileSync(trace,'utf8')).traceEvents,groups=analyze(events),negative=[];
  for(const[name,mutate]of [['missing-end',a=>a.splice(a.findIndex(e=>e.name==='n08-cal:1:e'),1)],['missing-thread-time',a=>delete a.find(e=>e.name==='n08-cal:1:e').tts],['wrong-mode',a=>a.find(e=>e.name==='n08-cal:1:e').args.data.detail='{"mode":"unknown"}']]){const copy=structuredClone(events);mutate(copy);assert.throws(()=>analyze(copy));negative.push(name);}
  const busyRatio=groups.busy.threadMs/groups.busy.wallMs,blockedRatio=groups.blocked.threadMs/groups.blocked.wallMs;
  const decision=busyRatio>=.7&&busyRatio<=1.3&&blockedRatio<.3?'COARSE_AGGREGATE_DISTINCTION_SUPPORTED_NOT_PER_CALL_PRECISION':'THREAD_CLOCK_CALIBRATION_NOT_ESTABLISHED';
  const result={groups,busyRatio,blockedRatio,decision,negativeControls:negative,versions:r.versions};save('analysis.json',JSON.stringify(result,null,2));return{busyRatio,blockedRatio,decision,emptyAnomalies:groups.empty.threadExceedsWall,negativeControls:negative};
 }}
],[import.meta.filename,contract,electron],()=>files);
