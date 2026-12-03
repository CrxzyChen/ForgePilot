import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const reference='artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json',r=JSON.parse(readFileSync(reference,'utf8')),frames:string[]=r.cases[0].details.frames,packets=frames.map(p=>{assert.equal(hashFile(p),r.hashes[p]);return packNativeControllerRender(JSON.parse(readFileSync(p,'utf8')).payload.controller);});
mkdirSync('artifacts/engine-functional/r15-worker-wire-intrinsic-transfer',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-worker-wire-intrinsic-transfer/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','worker-wire-intrinsic-transfer','OFFLINE_ACTUAL_FULL_PACKET_MOVE_COST_NOT_ENDPOINT_QUALIFICATION',[
 {id:'actual-full-parent-fixed-buffer-three-alternating120warm600sample-transfer-byte-equality-and-detachment',run(){assert.equal(typeof ArrayBuffer.prototype.transferToFixedLength,'function');const rows:any[]=[],reports=[];
  for(let repetition=0;repetition<3;repetition++)for(const route of [['copy','structured','intrinsic'],['intrinsic','copy','structured'],['structured','intrinsic','copy']][repetition]!){
   for(let sample=0;sample<720;sample++){const expected=packets[sample%packets.length]!.values,input=expected.slice(0),began=performance.now();let value:ArrayBuffer;
    if(route==='copy'){value=new ArrayBuffer(input.byteLength);new Uint8Array(value).set(new Uint8Array(input));}
    else if(route==='structured')value=structuredClone(input,{transfer:[input]});else value=input.transferToFixedLength();
    const elapsedMs=performance.now()-began;assert.deepEqual(new Uint8Array(value),new Uint8Array(expected));assert.equal(input.byteLength,route==='copy'?expected.byteLength:0);assert.equal(value.resizable,false);rows.push({repetition,route,sample,warm:sample<120,bytes:value.byteLength,elapsedMs});
   }
   const hot=rows.filter(row=>row.repetition===repetition&&row.route===route&&!row.warm),times=hot.map(row=>row.elapsedMs).sort((a,b)=>a-b);assert.equal(hot.length,600);reports.push({repetition,route,samples:600,meanMs:times.reduce((a,b)=>a+b,0)/times.length,p95Ms:times[Math.ceil(times.length*.95)-1]});
  }
  const path=join(out,'measurements.json');writeFileSync(path,JSON.stringify({rows,reports,qualification:'NOT_RUN_ENDPOINT'},null,2));files.push(path);return{path,reports,totalRows:rows.length,allFullBytesEqual:true,moveInputsDetached:true,sourcePreparationOutsideInterval:true,defaultInputAndRss:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-worker-wire-intrinsic-transfer.ts','docs/design/R15-WORKER-WIRE-INTRINSIC-TRANSFER-EXPERIMENT.json',reference,'studio/resource-validation/native-controller-number-admission.ts',...frames],()=>files);
