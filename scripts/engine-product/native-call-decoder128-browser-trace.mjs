/** No CPU profiler or extra GL calls; bounded native/browser wall-span trace. */
import assert from 'node:assert/strict';
import {appendFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
export function createCadenceBrowserTrace(cdp,evaluate,out){
 const categories=['gpu','toplevel','config.scheduler.record_task_post_time','devtools.timeline','blink.user_timing','blink'];
 const usage=[];let active=false,overflow=false,unsubscribe;
 return{
  async start(){
   assert(!active);const available=await cdp.call('Tracing.getCategories');
   for(const c of categories)assert(available.categories.includes(c),'MISSING_CATEGORY:'+c);
   unsubscribe=cdp.on('Tracing.bufferUsage',r=>{if(usage.length===64)overflow=true;else usage.push(r);});
   await cdp.call('Tracing.start',{categories:'-*,'+categories.join(','),transferMode:'ReturnAsStream',streamFormat:'json',bufferUsageReportingInterval:500});active=true;
   writeFileSync(join(out,'cadence-browser-config.json'),JSON.stringify({categories,available:available.categories,maxBytes:33554432,rafs:128,cpuProfiler:false,gpuQueries:false}));
   await evaluate('window.__n08Cadence.begin()');
  },
  async stop(){
   assert(active);active=false;const scalar=await evaluate('window.__n08Cadence.report()');
   assert.equal(scalar.status,'CAPTURED');assert.equal(scalar.frames,128);assert.equal(scalar.overflow,0);
   writeFileSync(join(out,'cadence-scalar.json'),JSON.stringify(scalar,null,2));
   let timer,off;const done=new Promise((yes,no)=>{off=cdp.on('Tracing.tracingComplete',yes);timer=setTimeout(()=>no(Error('NATIVE_CALL_TRACE_SEAL_TIMEOUT')),15000);});done.catch(()=>{});
   try{
    await cdp.call('Tracing.end');const seal=await done;assert(seal.stream&&!seal.dataLossOccurred);
    assert(!overflow&&usage.every(r=>Number.isFinite(r.percentFull)&&r.percentFull<.95));
    const path=join(out,'cadence-browser-trace.json');writeFileSync(path,'',{flag:'wx'});let bytes=0;
    try{for(;;){const p=await cdp.call('IO.read',{handle:seal.stream,size:1048576}),data=Buffer.from(p.data,p.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=33554432);appendFileSync(path,data);if(p.eof)break;}}
    finally{await cdp.call('IO.close',{handle:seal.stream});}
    const result={status:'SEALED',bytes,usage,dataLossOccurred:seal.dataLossOccurred??false,scalar,
     scope:'Current ordinary128RAF with native query boundaries; tracing wall occupancy, not native CPU or GPU hardware duration; no forcedGC or GPUquery.'};
    writeFileSync(join(out,'cadence-browser-result.json'),JSON.stringify(result,null,2));return result;
   }finally{clearTimeout(timer);off?.();unsubscribe?.();}
  },
 };
}
