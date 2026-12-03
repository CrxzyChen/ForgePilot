/** One bounded browser trace around the existing GPU observer; no added fence polls. */
import assert from 'node:assert/strict';
import {installOneShotFrameDrain} from './one-shot-frame-drain.mjs';
import {appendFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
export function createCompleteFrameTrace(cdp,evaluate,out){
 const mode=process.argv[3];assert(['control-a','hold','control-b'].includes(mode));
 const categories=['devtools.timeline','blink.user_timing','cc','viz','benchmark','disabled-by-default-cc.debug.scheduler'];
 const usage=[];let active=false,overflow=false,unsubscribe;
 return{
  async start(){
   assert(!active);const available=await cdp.call('Tracing.getCategories');
   for(const c of categories)assert(available.categories.includes(c),'MISSING_CATEGORY:'+c);
   unsubscribe=cdp.on('Tracing.bufferUsage',r=>{if(usage.length===64)overflow=true;else usage.push(r);});
   await cdp.call('Tracing.start',{categories:'-*,'+categories.join(','),transferMode:'ReturnAsStream',
    streamFormat:'json',bufferUsageReportingInterval:500});active=true;
   writeFileSync(join(out,'complete-frame-config.json'),JSON.stringify({categories,
    available:available.categories,maxBytes:33554432,gpuFrames:32,gpuIntervals:128,
    cpuProfiler:false,scope:'Diagnostic after 600 ordinary callbacks; full original 4200 callback lifecycle retained.'}));
   await evaluate('window.__n08FrameDrain=('+installOneShotFrameDrain.toString()+')(window,'+JSON.stringify({enabled:mode==='hold',afterFrames:8,holdMs:50})+')');
   await evaluate('window.__n08MainGpu.start()');
  },
  async stop(){
   assert(active);active=false;
   const drain=await evaluate('window.__n08FrameDrain.report()');assert.equal(drain.phase,'RESTORED');assert(drain.functionsRestored);assert.equal(drain.pending,0);assert.equal(drain.enabled,mode==='hold');assert.equal(drain.marks.length,4);
   if(mode==='hold'){assert(drain.deferrals>0&&drain.releaseAt-drain.activatedAt>=50);}else assert.equal(drain.deferrals,0);
   writeFileSync(join(out,'frame-drain.json'),JSON.stringify({mode,...drain},null,2));
   const scalar=await evaluate('(()=>{window.__n08MainGpu.stop();return window.__n08MainGpu.report();})()');
   assert.equal(scalar.status,'COMPLETE');assert.equal(scalar.frames,32);
   assert.equal(scalar.created,128);assert.equal(scalar.deleted,128);assert.equal(scalar.live,0);
   assert.deepEqual(scalar.errors,[]);assert.equal(scalar.marks.length,2);
   writeFileSync(join(out,'main-frame-gpu.json'),JSON.stringify(scalar,null,2));
   let timer,off;const done=new Promise((yes,no)=>{off=cdp.on('Tracing.tracingComplete',yes);timer=setTimeout(()=>no(Error('COMPLETE_FRAME_TRACE_SEAL_TIMEOUT')),15000);});done.catch(()=>{});
   try{
    await cdp.call('Tracing.end');const seal=await done;assert(seal.stream&&!seal.dataLossOccurred);
    assert(!overflow&&usage.every(r=>Number.isFinite(r.percentFull)&&r.percentFull<.95));
    const path=join(out,'complete-frame-trace.json');writeFileSync(path,'',{flag:'wx'});let bytes=0;
    try{for(;;){const part=await cdp.call('IO.read',{handle:seal.stream,size:1048576}),data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=33554432);appendFileSync(path,data);if(part.eof)break;}}
    finally{await cdp.call('IO.close',{handle:seal.stream});}
    const result={mode,drain,status:'SEALED',bytes,usage,dataLossOccurred:seal.dataLossOccurred??false,
     frames:scalar.frames,marks:scalar.marks,scope:'Browser feedback and four GPU command intervals. Instrumented diagnostic, not physical scanout or uninstrumented performance qualification.'};
    writeFileSync(join(out,'complete-frame-seal.json'),JSON.stringify(result,null,2));return result;
   }finally{clearTimeout(timer);off?.();unsubscribe?.();}
  },
 };
}
