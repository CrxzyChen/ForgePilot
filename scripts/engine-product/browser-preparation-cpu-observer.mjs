/** Bounded first20 call-stack samples inside the existing browser trace. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createBrowserTaskTrace as createBase} from './browser-gl-thread-trace-observer.mjs';
export function createBrowserTaskTrace(cdp,evaluate,out){
  const base=createBase(cdp,evaluate,out);let active=false;
  return{
    async start(){
      assert(!active);await base.start();
      await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});
      await cdp.call('Profiler.start');active=true;
    },
    async stop(){
      assert(active);active=false;
      const {profile}=await cdp.call('Profiler.stop');await cdp.call('Profiler.disable');
      const payload=JSON.stringify(profile);writeFileSync(join(out,'preparation-cpu-profile.json'),payload,{flag:'wx'});
      const failures=[];
      if(!Array.isArray(profile.nodes)||!profile.nodes.length||profile.nodes.length>65536)failures.push('NODE_BOUND');
      if(!Array.isArray(profile.samples)||!profile.samples.length||profile.samples.length>32768)failures.push('SAMPLE_BOUND');
      if(profile.timeDeltas?.length!==profile.samples?.length)failures.push('DELTA_COUNT');
      if(!profile.timeDeltas?.every(t=>Number.isFinite(t)&&t>=0))failures.push('NEGATIVE_OR_INVALID_DELTA');
      if(!(profile.endTime>profile.startTime))failures.push('CLOCK_ORDER');
      if(Buffer.byteLength(payload)>16777216)failures.push('BYTE_BOUND');
      writeFileSync(join(out,'preparation-cpu-result.json'),JSON.stringify({identity:'n08-preparation-cpu/1',status:failures.length?'FAIL':'SEALED',failures,bytes:Buffer.byteLength(payload),nodes:profile.nodes?.length,samples:profile.samples?.length,intervalUs:1000,scope:'First20 inputs including observation work; CPU profile starts after browser start and stops before browser seal. No uncalibrated crossclock join; sampling weights are not exact CPU self time.'},null,2),{flag:'wx'});
      const result=await base.stop();assert.deepEqual(failures,[]);return result;
    },
  };
}
