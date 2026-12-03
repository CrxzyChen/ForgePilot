import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {hostTraceTransform as nativeTransform} from './native-roundtrip-trace-transform.mjs';
export function hostTraceTransform(code,file,edits){
  code=nativeTransform(code,file,edits);
  if(resolve(file)!==resolve('studio/runtime-host/native-project-session.ts'))return code;
  const before="(globalThis as any).__n08WorkerMark?.('nativeReturned',performance.now());";
  assert.equal(code.split(before).length,2);
  code=code.replace(before,before+"\nif((globalThis as any).__n08WorkerActive)(globalThis as any).__n08WorkerActive.systemCost=result.system_cost;");
  edits.push({path:resolve(file),diagnostic:'n08-native-system-cost/1'});return code;
}
