import assert from 'node:assert/strict';
import {appendFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
function rendererMarks(){
  const rows=globalThis.__n08FenceTrace.report().rows,names=[];let inputs=0,active=true;
  const mark=(name,startTime,detail)=>{if(names.length>=64)throw Error('BROWSER_TASK_MARK_CAPACITY');names.push(name);performance.mark(name,{startTime,detail});};
  const firstRow=rows.length;mark('n08-task-start',performance.now(),{firstRow});
  globalThis.__n08TaskMarks={input(startTime){if(!active)return;if(++inputs>20)throw Error('BROWSER_TASK_INPUT_BOUND');mark('n08-task-input:'+inputs,startTime,{inputSequence:inputs});},end(){if(!active)throw Error('BROWSER_TASK_ALREADY_ENDED');active=false;mark('n08-task-end',performance.now(),{lastRow:rows.length-1,inputs});const result={version:'n08-task-marks/1',firstRow,lastRow:rows.length-1,inputs,names:[...names]};for(const name of names)performance.clearMarks(name);delete globalThis.__n08TaskMarks;return result;}};
  return{firstRow,capacity:64};
}
export function createBrowserTaskTrace(cdp,evaluate,out){
  const categories=["toplevel", "devtools.timeline", "v8.execute", "blink.user_timing", "blink", "blink.bindings", "gpu", "disabled-by-default-gpu.service", "disabled-by-default-gpu_cmd_queue", "mojom.flow"];const usage=[];let active=false,usageOverflow=false,unsubscribe;
  return{
    async start(){
      assert(!active);const available=await cdp.call('Tracing.getCategories');for(const c of categories)assert(available.categories.includes(c),'MISSING_CATEGORY:'+c);
      unsubscribe=cdp.on('Tracing.bufferUsage',row=>{if(usage.length>=64)usageOverflow=true;else usage.push(row);});
      await cdp.call('Tracing.start',{categories:'-*,'+categories.join(','),transferMode:'ReturnAsStream',streamFormat:'json',bufferUsageReportingInterval:500});active=true;
      const markers=await evaluate('('+rendererMarks.toString()+')()');await evaluate('globalThis.__n08GlNative.begin()');writeFileSync(join(out,'browser-task-config.json'),JSON.stringify({version:'n08-browser-task-collection/1',categories,available:available.categories,markers,maxBytes:33554432,inputCount:20},null,2));
    },
    async stop(){
      assert(active);active=false;const nativeMarks=await evaluate('globalThis.__n08GlNative.end()');assert.equal(nativeMarks.overflow,0);assert(nativeMarks.calls>0&&nativeMarks.retired);writeFileSync(join(out,'gl-native-marks.json'),JSON.stringify(nativeMarks,null,2));const markers=await evaluate('globalThis.__n08TaskMarks.end()');assert.equal(markers.inputs,20);
      let timer,off;const completion=new Promise((resolve,reject)=>{off=cdp.on('Tracing.tracingComplete',resolve);timer=setTimeout(()=>reject(Error('BROWSER_TASK_SEAL_TIMEOUT')),15000);});completion.catch(()=>{});
      try{
        await cdp.call('Tracing.end');const seal=await completion;assert(seal.stream&&!seal.dataLossOccurred,'BROWSER_TASK_TRACE_LOSS');assert(!usageOverflow&&usage.every(r=>Number.isFinite(r.percentFull)&&r.percentFull<.95),'BROWSER_TASK_USAGE_BOUND');
        const path=join(out,'browser-task-trace.json');writeFileSync(path,'',{flag:'wx'});let bytes=0;
        try{for(;;){const part=await cdp.call('IO.read',{handle:seal.stream,size:1048576}),data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;assert(bytes<=33554432,'BROWSER_TASK_TRACE_CAPACITY');appendFileSync(path,data);if(part.eof)break;}}finally{await cdp.call('IO.close',{handle:seal.stream});}
        const result={status:'SEALED',bytes,markers,usage,dataLossOccurred:seal.dataLossOccurred??false,scope:'First20inputs; renderer task wall-time only, not CPU cycle/GPU duration or ordinary qualification.'};writeFileSync(join(out,'browser-task-result.json'),JSON.stringify(result,null,2));return result;
      }finally{clearTimeout(timer);off?.();unsubscribe?.();}
    },
  };
}
