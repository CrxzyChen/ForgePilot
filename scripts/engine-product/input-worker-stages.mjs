/** Extend the frozen input-host diagnostic to attribute its actual RPC path. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {workerStageHook} from './input-worker-stage-hooks.mjs';
const source=resolve('scripts/engine-product/input-host-stages.mjs');
const contract=resolve('docs/development/contracts/N08-INPUT-WORKER-STAGES.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);edits.push({before,after});code=code.replace(before,after);}
replace("resolve('docs/development/contracts/N08-INPUT-HOST-STAGES.json')","resolve('docs/development/contracts/N08-INPUT-WORKER-STAGES.json')");
replace("code=code.replace(old,'docs/development/contracts/N08-INPUT-HOST-STAGES.json')","code=code.replace(old,'docs/development/contracts/N08-INPUT-WORKER-STAGES.json')");
replace('JSON.stringify(hostHook)', 'JSON.stringify('+JSON.stringify(workerStageHook())+'+hostHook)');
replace('__n08HostInputStages.flush();', '__n08HostInputStages.flush();(globalThis as any).__n08RpcTrace?.flush();');
replace("'input-host-stages','CURRENT120_HOST_INPUT_AND_RENDERER_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'", "'input-worker-stages','CURRENT120_WORKER_INPUT_AND_RENDERER_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'");
replace('artifacts.push(hostStagesPath);normal = true;', "artifacts.push(hostStagesPath);const rpcPath=join(out,'input-worker-stages.json');const rpc=read(rpcPath);assert.equal(rpc.identity,'n08-input-worker-stages/1');assert.equal(rpc.rows.length,120);assert.equal(rpc.overflow,0);assert.equal(rpc.pid,state.hostInputStages.pid);assert.equal(rpc.threadId,0);state.workerInputStages=rpc;artifacts.push(rpcPath);normal = true;");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-worker-stage-adapter-')),generated=join(out,'run.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
