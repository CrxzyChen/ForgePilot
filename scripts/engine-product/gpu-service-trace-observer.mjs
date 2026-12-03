/** Installed Chromium service tracing only; no additional GPU timestamp queries. */
import assert from 'node:assert/strict';
import {appendFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

function rendererMarks() {
  const trace = globalThis.__n08FenceTrace, rows=trace.report().rows, original=trace.event;
  const names=[]; let inputs=0,active=true;
  function mark(name,startTime,detail) {
    if(names.length>=4096)throw Error('GPU_SERVICE_MARK_CAPACITY');
    names.push(name);performance.mark(name,{startTime,detail});
  }
  const firstRow=rows.length;
  mark('n08-service-start',performance.now(),{firstRow});
  trace.event=function(...args) {
    const before=rows.length;original(...args);
    if(active&&args[0]>=1&&args[0]<=4&&args[1]&&rows.length===before+1) {
      const row=rows[before];
      mark('n08-fence-row:'+before,row[1],{row:before,kind:row[0],fence:row[2],value:row[3]});
    }
  };
  globalThis.__n08ServiceMarks={
    input(startTime) {if(!active)return;inputs++;if(inputs>20)throw Error('GPU_SERVICE_INPUT_BOUND');mark('n08-input-start:'+inputs,startTime,{inputSequence:inputs});},
    end() {
      if(!active)throw Error('GPU_SERVICE_ALREADY_ENDED');active=false;trace.event=original;
      mark('n08-service-end',performance.now(),{lastRow:rows.length-1,inputs});
      const result={version:'n08-service-marks/1',firstRow,lastRow:rows.length-1,inputs,names:[...names]};
      for(const name of names)performance.clearMarks(name);
      delete globalThis.__n08ServiceMarks;return result;
    },
  };
  return {firstRow,capacity:4096};
}

export function createGpuServiceTrace(cdp,evaluate,out) {
  const categories=['gpu','disabled-by-default-gpu.service','viz','blink.user_timing'];
  let active=false,usage=[],usageOverflow=false,unsubscribe;
  return {
    async start() {
      assert(!active);
      const available=await cdp.call('Tracing.getCategories');
      for(const category of categories)assert(available.categories.includes(category),'MISSING_CATEGORY:'+category);
      unsubscribe=cdp.on('Tracing.bufferUsage',row=>{if(usage.length>=64)usageOverflow=true;else usage.push(row);});
      await cdp.call('Tracing.start',{categories:'-*,'+categories.join(','),transferMode:'ReturnAsStream',streamFormat:'json',bufferUsageReportingInterval:500});
      active=true;
      const markers=await evaluate('('+rendererMarks.toString()+')()');
      writeFileSync(join(out,'gpu-service-config.json'),JSON.stringify({version:'n08-gpu-service-collection/1',categories,available:available.categories,markers,maxBytes:33554432,inputCount:20},null,2));
    },
    async stop() {
      assert(active);active=false;
      const markers=await evaluate('globalThis.__n08ServiceMarks.end()');assert.equal(markers.inputs,20);
      let timer,off;
      const completion=new Promise((resolve,reject)=>{
        off=cdp.on('Tracing.tracingComplete',resolve);
        timer=setTimeout(()=>reject(Error('GPU_SERVICE_SEAL_TIMEOUT')),15000);
      });
      completion.catch(()=>{});
      try {
        await cdp.call('Tracing.end');const seal=await completion;
        assert(seal.stream&&!seal.dataLossOccurred,'GPU_SERVICE_TRACE_LOSS');
        assert(!usageOverflow&&usage.every(row=>Number.isFinite(row.percentFull)&&row.percentFull<.95),'GPU_SERVICE_USAGE_BOUND');
        const path=join(out,'gpu-service-trace.json');writeFileSync(path,'',{flag:'wx'});let bytes=0;
        try {
          for(;;) {
            const part=await cdp.call('IO.read',{handle:seal.stream,size:1048576});
            const data=Buffer.from(part.data,part.base64Encoded?'base64':'utf8');bytes+=data.length;
            assert(bytes<=33554432,'GPU_SERVICE_TRACE_CAPACITY');appendFileSync(path,data);
            if(part.eof)break;
          }
        } finally {await cdp.call('IO.close',{handle:seal.stream});}
        const result={status:'SEALED',bytes,markers,usage,dataLossOccurred:seal.dataLossOccurred??false,scope:'First20inputs only; service CPU/queue events are not GPU elapsed queries or performance qualification.'};
        writeFileSync(join(out,'gpu-service-result.json'),JSON.stringify(result,null,2));return result;
      } finally {clearTimeout(timer);off?.();unsubscribe?.();}
    },
  };
}
