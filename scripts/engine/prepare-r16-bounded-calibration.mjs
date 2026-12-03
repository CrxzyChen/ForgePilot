import assert from 'node:assert/strict';
import {cpSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,relative,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
import {boundCalibrationObserver} from './bounded-calibration-observer.ts';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r16-bounded-calibration-observer');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app'),hashes={};
const bind=(path,expected)=>{path=resolve(path);const actual=hashFile(path);if(expected!==undefined)assert.equal(actual,expected,path);hashes[path]=actual;};
const contractPath='docs/testing/R16-BOUNDED-CALIBRATION-OBSERVER-v1.json',contract=readJson(contractPath);
const checked='artifacts/engine-functional/R16/bounded-calibration-observer/run-QpNwp9/result.json',check=readJson(checked);
assert.equal(check.status,'PASS');assert.deepEqual(check.failures,[]);assert.deepEqual(check.skips,[]);
for(const[p,h]of Object.entries({...check.hashes,...check.artifactHashes}))bind(p,h);
const deliveryPath='artifacts/engine-functional/r18-actual-viewport/prepared-KYuWsT/delivery.json',delivery=readJson(deliveryPath);
const files=root=>readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
for(const path of files(delivery.applicationRoot))if(!relative(delivery.applicationRoot,path).split(/[\\/]/u).includes('dist')){
 assert(delivery.hashes[path],path);bind(path,delivery.hashes[path]);
}
// Copy only the private installation, excluding its old JS bundles and per-run user data.
for(const entry of readdirSync(delivery.applicationRoot,{withFileTypes:true}))if(entry.name!=='dist')
 cpSync(join(delivery.applicationRoot,entry.name),join(app,entry.name),{recursive:true});
const nativePath='artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json',native=readJson(nativePath);
const rebuiltJsSourceDrift=[];
for(const[p,h]of Object.entries(native.sourceHashes)){
 if(hashFile(p)!==h){assert(relative(resolve('studio'),resolve(p)).match(/^(?!\.\.)[^:]+\.ts$/u),p);rebuiltJsSourceDrift.push({path:p,previous:h,current:hashFile(p),scope:'Fresh JS build; not a compiled native source'});bind(p);}
 else bind(p,h);
}
const runtime=native.executables.find(e=>e.name==='game-runtime');assert(runtime);bind(runtime.path,runtime.sha256);
copyFileSync(runtime.path,join(app,'target/debug/game-runtime.exe'));
for(const directory of ['studio','schemas','templates'])for(const path of files(resolve(directory)))bind(path);
for(const path of [process.argv[1],process.execPath,delivery.runtimeExecutable,contractPath,checked,deliveryPath,nativePath,
 'scripts/build-electron.mjs','scripts/mikktspace-bundle-plugin.mjs','scripts/copy-installed-authoring-fixtures.mjs','package-lock.json',
 'scripts/engine/run-r16-memory-observer-pair.py','scripts/engine/suspended-owned-process.py',
 'scripts/engine/evaluate-r16-memory-lifecycle.py','scripts/engine/observe-r16-owned-memory-timeline-v3.py',
 'scripts/engine/lifecycle-record-writes.ts'])bind(path);
const plan={identity:'r16-current-bounded-calibration/1',status:'FROZEN_BEFORE_BUILD_AND_COLLECTION',
 originalCases:contract.originalCases,method:contract.identity,pairs:3,order:['active','idle'],warmupCycles:9,measuredCycles:30,framesPerCycle:120,
 observer:'Existing suspended-owned-process launcher and100ms v3 observer, ready before child resume and ending after child result. Old in-process timeline fences replaced by the existing parent exit handshake.',
 rationale:'Historical reference retains39complete cycles and79queries per arm and has148changed Studio sources. Recollect only after corrected bounded observer/current-source admission; do not fit a numeric tolerance to old drift.',
 stop:'Retain every scheduled arm and failure; stop on invalid work,observation,identity or source drift. No replacement run chosen for memory values. Reference observations alone cannot qualify memory.',
 native:'Current pinned Release game-runtime; other immutable private installation binaries retain their recorded build identities. No whole-native rebuild or installation claim.',
 rebuiltJsSourceDrift,numericTolerance:null,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'plan.json'),JSON.stringify(plan,null,2)+'\n');bind(join(out,'plan.json'));
const built=spawnSync(process.execPath,['scripts/build-electron.mjs'],{cwd:process.cwd(),env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
writeFileSync(join(out,'build-result.json'),JSON.stringify(built,null,2));assert.equal(built.status,0,built.stderr);
const fixturePath='artifacts/engine-functional/r16-current-audio-lifecycle/prepared-1tm0l1oi/prepared.json',fixture=readJson(fixturePath);
const priorProject=join(fixture.windows[0].directory,'project');bind(fixturePath);
const assertions=text=>{const f=ts.createSourceFile('probe.mjs',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),a=[];
 const visit=n=>{if(ts.isCallExpression(n)&&/^assert(?:\.|$)/u.test(n.expression.getText(f)))a.push(n.getText(f));ts.forEachChild(n,visit);};visit(f);return a;};
const windows=[];
for(let repetition=1;repetition<=3;repetition++)for(const arm of ['active','idle']){
 const dir=join(out,`pair-${repetition}-${arm}`),project=join(dir,'project');mkdirSync(project,{recursive:true});let fixtureFiles=0;
 for(const path of files(priorProject)){
  const local=relative(priorProject,path);if(local.split(/[\\/]/u).includes('.aigame'))continue;
  bind(path,fixture.hashes[path]);assert(fixture.hashes[path]);const destination=join(project,local);
  mkdirSync(dirname(destination),{recursive:true});copyFileSync(path,destination);bind(destination);fixtureFiles++;
 }assert.equal(fixtureFiles,77);
 const originalPath=resolve(contract[arm+'Source']),original=readFileSync(originalPath,'utf8');
 const bounded=boundCalibrationObserver(original,arm);let code=bounded.source;const edits=[...bounded.edits];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,()=>after);edits.push({before,after});};
 replace(original.split('\n').find(line=>line.startsWith('const out=')),`const out=${JSON.stringify(dir)},root=${JSON.stringify(project)},appRoot=${JSON.stringify(app)};`);
 replace("await timelineFence('timeline-start');",'/* Parent starts v3 observer before resuming this child. */');
 replace("await timelineFence('timeline-stopped');",'/* Parent keeps v3 observer until the final result. */');
 replace('win?.destroy();app.exit(failure?1:0);','const observerDeadline=performance.now()+15000;while(!existsSync(out+"/observer-stopped.json")&&performance.now()<observerDeadline)await new Promise(r=>setTimeout(r,10));if(!existsSync(out+"/observer-stopped.json")){write("observer-handshake-failure",{error:"OBSERVER_STOP_TIMEOUT"});failure??="OBSERVER_STOP_TIMEOUT";}win?.destroy();app.exit(failure?1:0);');
 // Repetition labels are metadata only, and retain the original literal elsewhere.
 const labelCount=code.split('repetition:2').length-1;assert(labelCount>=1);code=code.replaceAll('repetition:2',`repetition:${repetition}`);
 if(arm==='idle'){
  const match=code.match(/const calibrationSchedule=JSON\.parse\(readFileSync\(([^\n]+?),["']utf8["']\)\)/u);
  assert(match,'Idle schedule anchor');
  replace(match[0],`const calibrationSchedule=JSON.parse(readFileSync(${JSON.stringify(join(out,`schedule-${repetition}.json`))},'utf8'))`);
 }
 assert.deepEqual(assertions(code),assertions(original));
 const entry=join(dir,'probe.mjs');writeFileSync(entry,code);bind(entry);
 const syntax=spawnSync(process.execPath,['--check',entry],{encoding:'utf8',windowsHide:true});assert.equal(syntax.status,0,syntax.stderr);
 const method={identity:'r16-memory-acceptance-amendment/1',contractSha256:hashFile('docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json'),warmupCycles:9,measuredCycles:30,
  source:originalPath,sourceHash:hashFile(originalPath),candidate:entry,candidateHash:hashFile(entry),boundedMethod:contract.identity,
  edits,preservedAssertCalls:assertions(code).length,repetitionLabelReplacement:{from:2,to:repetition,count:labelCount},fixtureFiles,qualification:'NOT_RUN'};
 writeFileSync(join(dir,'method.json'),JSON.stringify(method,null,2)+'\n');bind(join(dir,'method.json'));
 windows.push({repetition,arm,mode:'on',directory:dir,entry});
}
for(const path of files(app))bind(path);
for(const[p,h]of Object.entries(hashes))assert.equal(hashFile(p),h,p);
const prepared={identity:plan.identity,status:'PREPARED_NOT_EXECUTED',applicationRoot:app,windows,electron:delivery.runtimeExecutable,node:process.execPath,
 hashes,plan:join(out,'plan.json'),qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify(prepared,null,2)+'\n');console.log(JSON.stringify({prepared:path,windows:windows.length}));
