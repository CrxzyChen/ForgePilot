/** Diagnostic build only; reuse bounded native counters and keep clock domains. */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {hostTraceTransform as workerTransform} from './worker-input-trace-transform.mjs';
export function hostTraceTransform(code,file,edits){
  code=workerTransform(code,file,edits);
  const names=['studio/runtime-host/native-session-host.ts','studio/workspace/runtime-session-worker.ts','studio/runtime-host/adapters/native-runtime-client.ts','studio/runtime-host/spawn-native-worker-pipes.ts'];
  const index=names.findIndex(p=>resolve(p)===resolve(file));if(index<0)return code;
  code=code.replaceAll('\r\n','\n');
  function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
  const mark=name=>`(globalThis as any).__n08WorkerMark?.('${name}',performance.now());`;
  if(index===0){
    code+='\nimport {writeFileSync as n08WriteNativeRoundTrip} from "node:fs";\n';
    replace('spawn(this.#executable, [], {',"spawn(this.#executable, ['--trace-compound-cost','--trace-compound-after-tick=600'], {");
    replace("      case 'reply': {", "      case 'reply': {\nif((message as any).__n08NativeRoundTrip)n08WriteNativeRoundTrip(process.env.N08_WINDOW_OUTPUT+'/native-roundtrip.json',JSON.stringify((message as any).__n08NativeRoundTrip));");
  }
  if(index===1){
    code+=`\nimport {PerformanceObserver as N08WorkerGcObserver} from 'node:perf_hooks';
const n08GcRows:Array<[number,number]>=[];let n08GcOverflow=0,n08GcEnabled=false;
function n08GcEntries(entries:Array<{startTime:number;duration:number}>){for(const entry of entries){if(n08GcRows.length<4096)n08GcRows.push([entry.startTime,entry.duration]);else n08GcOverflow++;}}
const n08GcObserver=new N08WorkerGcObserver(list=>n08GcEntries(list.getEntries()));
function n08BeginWorkerGc(){if(!n08GcEnabled){n08GcEnabled=true;n08GcObserver.observe({entryTypes:['gc']});}}
function n08EndWorkerGc(){n08GcEntries(n08GcObserver.takeRecords());n08GcObserver.disconnect();return {clock:'worker-performance',rows:n08GcRows,overflow:n08GcOverflow};}
`;
    replace('  if(traced){if((globalThis as any).__n08WorkerActive)', '  if(traced)n08BeginWorkerGc();\n  if(traced){if((globalThis as any).__n08WorkerActive)');
    replace("      presentation: op === 'commitFrontier' ? undefined : presentation(),", "      ...(op==='dispose'?{__n08NativeRoundTrip:{version:'n08-native-roundtrip/1',native:(globalThis as any).__n08NativeStderr,gc:n08EndWorkerGc()}}:{}),\n      presentation: op === 'commitFrontier' ? undefined : presentation(),");
  }
  if(index===2){
    replace('    this.#child.stdin.write(next.frame);',mark('dispatch')+'\n    this.#child.stdin.write(next.frame);');
    replace('    this.#work.receivedBytes += chunk.length;',mark('chunk')+'\n    this.#work.receivedBytes += chunk.length;');
    replace('      this.#stderrBytes += chunk.length;', `      const diagnostic=(globalThis as any).__n08NativeStderr??=((globalThis as any).__n08NativeStderr={pid:this.#child.pid,bytes:0,text:''});
      diagnostic.bytes+=chunk.length;if(diagnostic.bytes<=65536)diagnostic.text+=chunk.toString('utf8');
      this.#stderrBytes += chunk.length;`);
  }
  if(index===3)replace('return spawn(executable, [], {',"return spawn(executable, ['--trace-compound-cost','--trace-compound-after-tick=600'], {");
  edits.push({path:resolve(file),diagnostic:'n08-native-roundtrip/1'});return code;
}
