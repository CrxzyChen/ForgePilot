import { appendFileSync,readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve,basename,dirname,join } from 'node:path';
import { Session } from 'node:inspector';
import { getHeapSpaceStatistics,getHeapStatistics } from 'node:v8';
import { PerformanceObserver } from 'node:perf_hooks';

const projectIndex=process.argv.indexOf('--project');
const project=projectIndex>=0?resolve(process.argv[projectIndex+1]):'';
const selected=process.env.AIGAME_R17_MEMORY_DIAGNOSTIC_DIR &&
  resolve(process.argv[1]??'')===resolve('studio/server/engine-mcp-server.ts') &&
  basename(project)==='mcp' && basename(dirname(project))==='mixed' &&
  project.startsWith(resolve('artifacts/engine-functional/r17-control-phase-baseline')+'\\');

if(selected){
 const root=resolve(process.env.AIGAME_R17_MEMORY_DIAGNOSTIC_DIR),out=join(root,String(process.pid));mkdirSync(out);
 const rowsPath=join(out,'counters.jsonl');writeFileSync(rowsPath,'',{flag:'wx'});
 const contract=JSON.parse(readFileSync('docs/testing/R17-MIXED-CONTROL-MEMORY-DIAGNOSTIC-v1.json','utf8'));
 const limits=contract.limits,session=new Session();session.connect();
 const post=(method,params={})=>new Promise((ok,no)=>session.post(method,params,(e,r)=>e?no(e):ok(r)));
 let rows=0,profileCount=0,stopping=false,observedSequence=-1,started=false;
 const profiles=[],errors=[];let timer,deadline;
 function emit(kind,extra={}){
  if(rows>=limits.maximumRows)throw Error('DIAGNOSTIC_ROW_LIMIT');
  appendFileSync(rowsPath,JSON.stringify({sequence:rows++,kind,pid:process.pid,unixMs:Date.now(),monotonicNs:process.hrtime.bigint().toString(),
   memory:process.memoryUsage(),heap:getHeapStatistics(),spaces:getHeapSpaceStatistics(),...extra})+'\n');
 }
 function profile(label){
  if(profileCount>=limits.maximumProfiles)return Promise.reject(Error('DIAGNOSTIC_PROFILE_LIMIT'));
  profileCount++;
  return post('HeapProfiler.getSamplingProfile').then(({profile})=>{
   const bytes=JSON.stringify({identity:contract.identity,pid:process.pid,label,unixMs:Date.now(),profile,qualification:'NOT_RUN'});
   if(Buffer.byteLength(bytes)>limits.maximumProfileBytes)throw Error('DIAGNOSTIC_PROFILE_BYTES');
   const path=join(out,`profile-${profiles.length}.json`);writeFileSync(path,bytes+'\n',{flag:'wx'});profiles.push({path,label});
  });
 }
 let pending=Promise.resolve();
 function observe(){
  emit('periodic');
  const events=readFileSync(process.env.AIGAME_R17_MEMORY_WINDOW_EVENTS,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  for(const e of events){
   if(e.sequence<=observedSequence)continue;
   observedSequence=e.sequence;
   if(e.preset==='mixed' && e.phase==='measured' && e.direction==='restore' && (e.boundary==='end'||e.block===0)){
    emit('observed-group-boundary',{event:e,observedLagMs:Date.now()-e.afterUnixMs});
    pending=pending.then(()=>profile(e)).catch(error=>{errors.push(String(error));});
   }
  }
 }
 const gc=new PerformanceObserver(list=>{
  try{for(const entry of list.getEntries())emit('gc-notification',{gc:{startTime:entry.startTime,duration:entry.duration,detail:entry.detail}});}
  catch(error){errors.push(String(error));}
 });
 async function stop(reason){
  if(stopping)return;stopping=true;clearInterval(timer);clearTimeout(deadline);gc.disconnect();
  try{
   observe();await pending;
   if(started && profileCount<limits.maximumProfiles)await profile({boundary:'final',reason});
   if(started)await post('HeapProfiler.stopSampling');
   emit('final',{reason});
  }catch(error){errors.push(String(error));}
  session.disconnect();
  writeFileSync(join(out,'result.json'),JSON.stringify({identity:contract.identity,status:errors.length?'INCOMPLETE':'RECORDED_DIAGNOSTIC',
   pid:process.pid,project,entry:process.argv[1],reason,rows,profiles,errors,versions:process.versions,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
 }
 try{
  await post('HeapProfiler.startSampling',{samplingInterval:limits.samplingIntervalBytes});started=true;
  emit('start');gc.observe({entryTypes:['gc']});
  timer=setInterval(()=>{try{observe();}catch(error){errors.push(String(error));void stop('observer-error');}},limits.intervalMs);timer.unref();
  deadline=setTimeout(()=>void stop('diagnostic-deadline'),limits.targetObservationMs);deadline.unref();
  process.once('beforeExit',()=>void stop('beforeExit'));
  process.once('exit',()=>{
   if(!stopping)writeFileSync(join(out,'unsealed.json'),JSON.stringify({identity:contract.identity,status:'INCOMPLETE_FORCED_EXIT',rows,profiles,errors})+'\n');
  });
 }catch(error){errors.push(String(error));await stop('start-failure');}
}
