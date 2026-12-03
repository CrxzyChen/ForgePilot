import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {hostTraceTransform as base} from './host-input-trace-transform.mjs';
import {hashFile} from '../engine/evidence.ts';
const buildPath=resolve('artifacts/engine-product/N08/host-permit-probe-502d559m/result.json'),build=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(build.status,'PASS');assert.equal(hashFile(build.binary),build.binarySha256);
export function hostTraceTransform(code,file,edits){
  code=base(code,file,edits);
  const name=resolve(file),scheduler=resolve('studio/runtime-host/native-host-scheduler.ts'),control=resolve('studio/workspace/runtime-control-service.ts');
  if(name!==scheduler&&name!==control)return code;
  code=code.replaceAll('\r\n','\n');
  const trace='(globalThis as any).__n08HostInputTrace';
  const event=(kind,owner,data)=>`${trace}?.event('${kind}',${owner},${data});`;
  function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
  if(name===scheduler){
    replace("spawn(this.executable, ['--host-schedule']",`spawn(${JSON.stringify(build.binary)}, ['--host-schedule','--trace-host-permits']`);
    replace("    process.stdout.on('data', (data: Buffer) => {","    process.stdout.on('data', (data: Buffer) => {\n      const n08Arrival=performance.now();");
    replace('          const value = JSON.parse(line) as Record<string, unknown>;',`          const value = JSON.parse(line) as Record<string, unknown>;
          const n08=value.trace;
          if(value.status==='ack'||value.status==='tick'){
            if(!n08||typeof n08!=='object'||(n08 as any).version!=='n08-host-permit/1')throw Error('HOST_PERMIT_TRACE_INVALID');
            delete value.trace;
            ${event('scheduleReply','this','{pid:process.pid,arrival:n08Arrival,status:value.status,id:value.id,epoch:value.epoch,permit:value.permit,native:n08}')}
          }`);
    replace('              child.process.stdin.write(',event('scheduleSend','this','{pid:child.process.pid,id,action}')+'\n              child.process.stdin.write(');
  }else{
    const before='    this.#timer = new NativeHostScheduler(executable, async () => {';
    replace(before,before+'\n'+event('scheduleDispatch','this.#session??this',`{scheduler:${trace}?.owner(this.#timer),busy:!!this.#busy,status:this.#status,tick:this.#session?.tick}`));
  }
  edits.push({path:name,diagnostic:'n08-host-permit-trace/1',buildPath,buildSha256:hashFile(buildPath),binary:build.binary,binarySha256:build.binarySha256});return code;
}
