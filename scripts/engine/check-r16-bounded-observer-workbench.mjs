import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname,relative} from 'node:path';
import ts from 'typescript';
import {boundLifecycleObserver} from './bounded-lifecycle-observer.ts';
import {reconstructLifecycleRecords} from './lifecycle-record-writes.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath='artifacts/engine-functional/r17-product-version/prepared-KFyjc5/prepared.json',prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const contractPath='docs/testing/R16-BOUNDED-OBSERVER-WORKBENCH-v1.json',contract=readJson(contractPath),sourceGatePath='artifacts/engine-functional/R16/memory-plateau-diagnostic-repetition-1/run-PlKaeI/result.json',sourceGate=readJson(sourceGatePath);
const prior=resolve('artifacts/engine-functional/r16-memory-plateau-workbench/run-mAcJd9'),priorProject=join(prior,'project'),sourcePath=join(prior,'probe.mjs');assert.equal(hashFile(sourcePath),sourceGate.artifactHashes[sourcePath]);
const base=resolve('artifacts/engine-functional/r16-bounded-observer-retention');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'workbench-')),root=join(out,'project');mkdirSync(root);
const inputs=new Set([process.argv[1],process.execPath,prepared.runtimeExecutable,preparedPath,contractPath,'docs/testing/R16-BOUNDED-OBSERVER-RETENTION-v1.json',sourceGatePath,sourcePath,'scripts/engine/bounded-lifecycle-observer.ts','scripts/engine/lifecycle-record-writes.ts','scripts/engine/evidence.ts','scripts/engine/evaluate-r16-memory-lifecycle.py','docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json',...Object.keys(prepared.sources),...Object.keys(prepared.hashes)]),artifacts=[];
let fixtureFiles=0;
for(const[p,h]of Object.entries(sourceGate.hashes)){
 const rel=relative(priorProject,p);if(rel.startsWith('..')||resolve(priorProject,rel)!==resolve(p))continue;
 assert.equal(hashFile(p),h,p);const to=join(root,rel);mkdirSync(dirname(to),{recursive:true});copyFileSync(p,to);inputs.add(p);inputs.add(to);fixtureFiles++;
}
assert(fixtureFiles>10);
// The original raw process observer remains unchanged, including retries/identity checks.
const observer=resolve('scripts/engine/owned-process-tree.py'),observerBinding=Object.entries(sourceGate.hashes).find(([p])=>resolve(p)===observer);assert(observerBinding);assert.equal(hashFile(observer),observerBinding[1]);inputs.add(observer);
const original=readFileSync(sourcePath,'utf8'),bounded=boundLifecycleObserver(original);let probe=bounded.source;const edits=[...bounded.edits];
const change=(before,after)=>{assert.equal(probe.split(before).length,2,before);probe=probe.replace(before,()=>after);edits.push({before,after});};
const oldPaths=probe.split('\n').find(line=>line.startsWith('const out='));assert(oldPaths);
change(oldPaths,'const out='+JSON.stringify(out)+',root='+JSON.stringify(root)+',appRoot='+JSON.stringify(prepared.applicationRoot)+';');
change('for(let cycle=0;cycle<99;cycle++){','for(let cycle=0;cycle<39;cycle++){');change('total:99','total:39');
change('same-real-Workbench-parent-9warmup90diagnostic-cycles120-','same-real-Workbench-parent-9warmup30measured-cycles120-');
change('nine fixed warmup plus ninety diagnostic cycles; original39 prefix separately assessed.','nine fixed warmup plus thirty measured cycles; bounded completed-record retention.');
const assertions=text=>{const file=ts.createSourceFile('probe.mjs',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),values=[];const visit=n=>{if(ts.isCallExpression(n)&&/^assert(?:\.|$)/u.test(n.expression.getText(file)))values.push(n.getText(file));ts.forEachChild(n,visit);};visit(file);return values;};
assert.deepEqual(assertions(probe),assertions(original));const entry=join(out,'probe.mjs');writeFileSync(entry,probe);artifacts.push(entry);
const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
const method=join(out,'method.json');writeFileSync(method,JSON.stringify({identity:'r16-memory-acceptance-amendment/1',contractSha256:hashFile('docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json'),warmupCycles:9,measuredCycles:30,boundedMethod:contract.identity,prepared:preparedPath,source:sourcePath,sourceHash:hashFile(sourcePath),candidate:entry,candidateHash:hashFile(entry),edits,preservedAssertCalls:assertions(original).length,fixtureFiles,qualification:'NOT_RUN'},null,2));artifacts.push(method);
await runEngineGate('R16',contract.identity,'bounded-observer-workbench','BASELINE',[{id:'current39-cycle-full-mixed-workload-and-bounded-collector',async run(){
 const env={...process.env,NODE_OPTIONS:'',AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'compute')};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[entry],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',timedOut=false;child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr+=b);
 const timer=setTimeout(()=>{timedOut=true;child.kill();},contract.childDeadlineMs);const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
 writeFileSync(join(out,'process.json'),JSON.stringify({exit,timedOut,stdout,stderr},null,2));
 for(const n of readdirSync(out))if(/\.(json|png)$/u.test(n))artifacts.push(join(out,n));
 const rebuilt=reconstructLifecycleRecords(out);artifacts.push(join(out,'cycles.json'),join(out,'process-observations.json'));
 const resourceAudit=join(out,'resource-audit.json');
 const evaluated=spawnSync('python',['-X','utf8','scripts/engine/evaluate-r16-memory-lifecycle.py',join(out,'cycles.json'),'--manifest',method,'--output',resourceAudit],{encoding:'utf8',windowsHide:true});artifacts.push(resourceAudit);
 const auditExecution=join(out,'resource-audit-process.json');writeFileSync(auditExecution,JSON.stringify({exit:evaluated.status,stdout:evaluated.stdout,stderr:evaluated.stderr},null,2));artifacts.push(auditExecution);
 const result=readJson(join(out,'workbench-result.json'));assert.equal(exit,0,JSON.stringify(result));assert(!timedOut);assert.equal(result.status,'PASS');assert.equal(result.cycles,39);assert.equal(rebuilt.cycles,39);assert.equal(rebuilt.observations,79);
 assert.equal(evaluated.status,0,evaluated.stdout+evaluated.stderr);
 return{receipt:join(out,'workbench-result.json'),method,cycles:39,frames:4680,scope:contract.limits};
}}],[...inputs],()=>artifacts);
console.log(JSON.stringify({out}));
