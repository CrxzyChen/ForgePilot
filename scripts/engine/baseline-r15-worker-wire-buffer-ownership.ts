import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {packNativeControllerRender} from '../../studio/presentation/native-controller-wire.ts';
import {ownEncodedNativeControllerRender} from '../../studio/resource-validation/native-controller-render.ts';
import {runEngineGate} from './evidence.ts';
const framesReport='artifacts/engine-functional/R15/private-parsed-pose-ownership-before/run-utnRP3/result.json',frames=Object.keys(JSON.parse(readFileSync(framesReport,'utf8')).hashes).filter(p=>/packet-\d+\.json$/u.test(p));
await runEngineGate('R15','r15-render-animation/1','worker-wire-buffer-ownership-before','BASELINE',[
 {id:'actual-full32actor-encoded-parent-eleven-epochs-receiver-complete-buffer-byte-copies',run(){let bytes=0,copies=0;
  for(const path of frames){const observation=JSON.parse(readFileSync(path,'utf8')).full;
   const catalog=JSON.parse(readFileSync('artifacts/engine-functional/R15/studio-controller-wire-reuse-before/run-AMGPUz/result.json','utf8'));const frame=catalog.cases[0].details.frames[0],c=JSON.parse(readFileSync(frame,'utf8')).payload.controller.catalog;
   const wire=packNativeControllerRender({version:'native-controller-render/1',catalog:c,observation});const setter=Uint8Array.prototype.set;let count=0,copyBytes=0;
   Uint8Array.prototype.set=function(input:any,offset?:number){if(input instanceof Uint8Array&&input.byteLength===wire.values.byteLength){count++;copyBytes+=input.byteLength;}return setter.call(this,input,offset);};
   try{ownEncodedNativeControllerRender(wire);}finally{Uint8Array.prototype.set=setter;}assert.equal(count,1);assert(wire.values.byteLength>0);bytes+=copyBytes;copies+=count;
  }return{actualEpochs:frames.length,actors:32,copies,copiedBytes:bytes,qualification:'NOT_RUN_ENDPOINT'};
 }}
],['scripts/engine/baseline-r15-worker-wire-buffer-ownership.ts','docs/design/R15-WORKER-WIRE-BUFFER-OWNERSHIP-CONTRACT.json','studio/resource-validation/native-controller-number-admission.ts','studio/resource-validation/native-controller-render.ts','studio/presentation/native-render-bridge.ts','studio/presentation/native-controller-render-transport.ts','studio/presentation/host-presentation-decoders.ts',framesReport,'artifacts/engine-functional/R15/controller-studio-input-pixel/run-MHMsIr/result.json','artifacts/engine-functional/R15/studio-same-host-cycles/run-QyMtRW/result.json',...frames]);
