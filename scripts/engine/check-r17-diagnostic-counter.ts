import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { createDiagnosticReturnAdmission } from '../../studio/workspace/diagnostic-return-admission.ts';
import type { ProjectDiagnostic } from '../../studio/workspace/studio-language-service.ts';
import { runEngineGate } from './evidence.ts';
const base=resolve('artifacts/engine-functional/r17-diagnostic-counter');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const row=(message:string):ProjectDiagnostic=>({path:'scripts/计数😀.ts',line:12345,column:11,endLine:12346,endColumn:99,severity:'error',code:'TS1134',message,source:'typescript'});
const specs=[{id:'ascii-exact-json-byte-boundary',unit:'x'},{id:'non-bmp-exact-json-byte-boundary',unit:'😀'},{id:'mixed-json-escapes-exact-byte-boundary',unit:'"\n\\\u0001😀'},{id:'well-formed-json-unpaired-surrogate-boundary',unit:'\ud800'}];
const fixtures=specs.map(s=>{const width=Buffer.byteLength(JSON.stringify(s.unit))-2,remaining=1048576-Buffer.byteLength(JSON.stringify([row('')]));const message=s.unit.repeat(Math.floor(remaining/width))+'x'.repeat(remaining%width),diagnostic=row(message);assert.equal(Buffer.byteLength(JSON.stringify([diagnostic])),1048576);return{...s,diagnostic};});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,scope:'COUNTER_ONLY_NOT_COMPILER_RESULT',fixtures:fixtures.map(f=>({id:f.id,jsonBytes:1048576,jsonSha256:createHash('sha256').update(JSON.stringify([f.diagnostic])).digest('hex')})),qualification:'NOT_RUN',formalAdmission:false},null,2));
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-diagnostic-counter','COUNTER_ONLY_EXACT_JSON_ORACLE_NOT_COMPILER_ACCEPTANCE',[
  ...fixtures.map(f=>({id:f.id,run(){createDiagnosticReturnAdmission()(f.diagnostic);const over={...f.diagnostic,message:f.diagnostic.message+'x'};assert.equal(Buffer.byteLength(JSON.stringify([over])),1048577);const failed=createDiagnosticReturnAdmission();assert.throws(()=>failed(over),{code:'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED'});assert.throws(()=>failed(row('small')),{code:'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED'});createDiagnosticReturnAdmission()(row('fresh'));return{counterOnly:true,exactBytes:1048576,overBytes:1048577,oneByteOverRejected:true,failedInvocationCannotReturnSuccess:true,freshInvocationAccepted:true};}})),
  {id:'aliased-diagnostic-rows-count-at-each-occurrence',run(){const overhead=Buffer.byteLength(JSON.stringify([row(''),row('')])),message='x'.repeat(Math.floor((1048576-overhead)/2)+1),diagnostic=row(message);assert(Buffer.byteLength(JSON.stringify([diagnostic,diagnostic]))>1048576);const admit=createDiagnosticReturnAdmission();admit(diagnostic);assert.throws(()=>admit(diagnostic),{code:'WORKSPACE_DIAGNOSTIC_BUDGET_EXCEEDED'});return{counterOnly:true,aliasedRowOccurrences:2,secondOccurrenceRejected:true};}},
],[process.argv[1]!,preactor,'docs/design/R17-DIAGNOSTIC-RETURN-CONTRACT-v1.json','studio/workspace/diagnostic-return-admission.ts','studio/contracts/project.ts']);
