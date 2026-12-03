import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/draw-fence-idle-unit-')),bundle=join(out,'candidate.mjs');
await build({entryPoints:['studio/electron/renderer/controller-gpu-candidate.ts'],bundle:true,platform:'node',format:'esm',outfile:bundle,logLevel:'silent'});
const {ControllerGpuCandidate}=await import(pathToFileURL(bundle).href);
function fixture(policy){let now=0,wait=2,deleted=0,cancelled=0,published=0;const gl={SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,TIMEOUT_EXPIRED:4,NO_ERROR:0,TRANSFORM_FEEDBACK_BINDING:10,MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS:11,getParameter(p){assert([10,11].includes(p));return p===11?4:null;},getIndexedParameter(_p,i){assert(i>=0&&i<4);return null;},isContextLost:()=>false,fenceSync:()=>({}),flush(){},getError:()=>0,deleteSync(){deleted++;},clientWaitSync(_sync,flags,timeout){assert.equal(flags,0);assert.equal(timeout,0);return wait;}};const fence=new ControllerGpuCandidate(gl,'same',{validateAndPublish(){published++;},cancel(){cancelled++;}},()=>now,policy);return{fence,time:v=>now=v,pending:()=>wait=4,counts:()=>({deleted,cancelled,published})};}
await runEngineGate('N08','engine-product-development/1','draw-fence-idle','SUBMITTED_MAIN_FRAME_IDLE_POLICY_DEFAULT_ANIMATION_DEADLINE_UNCHANGED',[
 {id:'default-animation-deadline-rejects-even-signalled-late-output',run(){const f=fixture();f.time(6000);assert.throws(()=>f.fence.poll('same'),/COMPLETION_TIMEOUT/u);assert.deepEqual(f.counts(),{deleted:1,cancelled:1,published:0});return f.counts();}},
 {id:'submitted-frame-signalled-after-idle-retires-without-error',run(){const f=fixture('pending');f.time(6000);assert.deepEqual(f.fence.poll('same'),{status:'ready',value:undefined});f.fence.cancel();assert.deepEqual(f.counts(),{deleted:1,cancelled:0,published:1});return f.counts();}},
 {id:'submitted-frame-still-pending-after-deadline-fails-once',run(){const f=fixture('pending');f.pending();f.time(4999);assert.equal(f.fence.poll('same').status,'pending');f.time(6000);assert.throws(()=>f.fence.poll('same'),/COMPLETION_TIMEOUT/u);f.fence.cancel();assert.deepEqual(f.counts(),{deleted:1,cancelled:1,published:0});return f.counts();}},
 {id:'idle-policy-preserves-identity-and-monotonic-clock-checks',run(){for(const [time,id,code]of [[1,'wrong','STALE'],[-1,'same','COMPLETION_TIMEOUT'],[NaN,'same','COMPLETION_TIMEOUT']]){const f=fixture('pending');f.time(time);assert.throws(()=>f.fence.poll(id),new RegExp(code));assert.deepEqual(f.counts(),{deleted:1,cancelled:1,published:0});}return{negativeControls:3};}},
],[import.meta.filename,'studio/electron/renderer/controller-gpu-candidate.ts','studio/electron/renderer/webgl3d-renderer.ts','docs/development/contracts/N08-DRAW-FENCE-IDLE.json'],()=>[bundle]);
