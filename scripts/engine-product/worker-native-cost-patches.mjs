import {hostReceiptPatches} from './host-receipt-patches.mjs';
import {workerReplyPatches} from './worker-reply-patches.mjs';
export const workerNativeCostPatches=structuredClone({...hostReceiptPatches,...workerReplyPatches});
function add(file,before,after){(workerNativeCostPatches[file]??=[]).push([before,after]);}
add('spawn-native-worker-pipes.ts','return spawn(executable, [], {',"return spawn(executable, ['--trace-compound-cost','--trace-compound-after-tick=600'], {");
add('native-session-host.ts','spawn(this.#executable, [], {',"spawn(this.#executable, ['--trace-compound-cost','--trace-compound-after-tick=600'], {");
add('native-runtime-client.ts','      this.#stderrBytes += chunk.length;',`      const trace=(globalThis as any).__n08NativeCost??=((globalThis as any).__n08NativeCost={bytes:0,text:'',nativePid:this.#child.pid,overflow:0});
      trace.bytes+=chunk.length;
      if(trace.nativePid!==this.#child.pid)trace.overflow++;
      if(trace.bytes<=65536)trace.text+=chunk.toString('utf8');else trace.overflow++;
      this.#stderrBytes += chunk.length;`);
// Capture on disposal only. No per-frame file writes or public protocol additions.
const worker=workerNativeCostPatches['runtime-session-worker.ts'];
worker[0][1]=worker[0][1].replace('new WorkerWaitObserver();','new WorkerWaitObserver({gcCapacity:4096});');
const disposal=worker.find(p=>p[0].includes('uiStateEncoder = new NativeUiStateEncoder();'));
disposal[1]=disposal[1].replace('(globalThis as any).__n08WorkerWait.sealToFile();',
 `(globalThis as any).__n08WorkerWait.sealToFile();
      __n08WriteNativeCost(process.env.N08_WINDOW_OUTPUT+'/worker-native-cost.json',JSON.stringify((globalThis as any).__n08NativeCost),{flag:'wx'});`);
worker[0][1]+="\nimport {writeFileSync as __n08WriteNativeCost} from 'node:fs';";
