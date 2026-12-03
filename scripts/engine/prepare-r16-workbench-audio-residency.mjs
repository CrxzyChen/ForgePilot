import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r16-workbench-audio-residency');
mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app'),window=join(out,'studio');
mkdirSync(app);mkdirSync(window);
const deliveryPath=resolve('artifacts/engine-functional/r18-studio-phases/prepared-RlYhoM/delivery.json');
const delivery=readJson(deliveryPath),sourcePath=resolve('studio/electron/renderer/native-audio-output-v2.ts');
const admissionPath=resolve('artifacts/engine-functional/r16-audio-residency/verified-8_aera5s/record.json');
assert.equal(hashFile(admissionPath),'36f54380f43211aea7e720280d5624eabc9e4e50680a55efd39044807c4f3cbd');
const admission=readJson(admissionPath);assert.equal(admission.status,'PASS_SCOPED_COUNTER_LIFECYCLE');
for(const[p,h]of Object.entries(admission.bindings))assert.equal(hashFile(p),h,p);
const bindings={},drift=[];
for(const[p,h]of Object.entries({...delivery.sources,...delivery.copied})){
 const actual=hashFile(p);
 if(actual!==h){assert.equal(resolve(p),sourcePath);assert.equal(h,'2e2dfff5b9f97f2f9b1d2023d27fcff05bd5a085dab88c2aeaf93f17d823d7a0');assert.equal(admission.bindings[sourcePath],actual);drift.push({path:p,before:h,after:actual});}
 bindings[resolve(p)]=actual;
}
assert.equal(drift.length,1);
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
// Fresh isolated root; copy only immutable installation inputs. All JS bundles
// below are rebuilt from current source, without prior timing instrumentation.
for(const entry of readdirSync(delivery.applicationRoot,{withFileTypes:true})){
 if(entry.name==='dist')continue;
 const from=join(delivery.applicationRoot,entry.name),to=join(app,entry.name);
 cpSync(from,to,{recursive:true});
}
const observer=resolve('scripts/engine/r16-audio-residency-observer.mjs');
const buildSource=resolve('scripts/build-electron.mjs');
let build=readFileSync(buildSource,'utf8');
const patches=[];
function edit(before,after){assert.equal(build.split(before).length,2,before);build=build.replace(before,after);patches.push({before,after});}
for(const name of ['mikktspace-bundle-plugin','copy-installed-authoring-fixtures']){
 const before="from './"+name+".mjs'";
 edit(before,'from '+JSON.stringify(pathToFileURL(resolve('scripts',name+'.mjs')).href));
}
const transformed=join(out,'native-audio-output-v2.instrumented.ts');
const appended='\nimport {observeAudioResidency as __observeAudioResidency} from '+JSON.stringify(observer.replaceAll('\\','/'))+';\n__observeAudioResidency(NativeStudioAudioOutputV2);\n';
const instrumented=readFileSync(sourcePath,'utf8')+appended;
writeFileSync(transformed,instrumented);
edit('plugins: [react()],',`plugins: [{name:'r16-private-audio-residency',enforce:'pre',transform(code,id){if(resolve(id)!==${JSON.stringify(sourcePath)})return null;return {code:code+${JSON.stringify(appended)},map:null};}},react()],`);
const driver=join(out,'build.mjs');writeFileSync(driver,build);
const target=join(app,'dist/electron');assert(relative(base,target)&&!relative(base,target).startsWith('..'));
const contract={identity:'r16-workbench-audio-residency/1',status:'FROZEN_BEFORE_COLLECTION',originalCases:['P85-02-C4','P86-02-C2'],
 parents:1,warmupCycles:9,measuredCycles:30,framesPerCycle:120,uiNodes:200,voices:32,
 purpose:'Observe current ordinary audio2 owners in the original mixed lifecycle. Reuse all original40assertions and resource evaluator. No extra RSS matrix or positive memory qualification.',
 observer:'Bounded128weak owners and256numeric retirement events; original update/dispose result and promise identities preserved. Observe live and immediate original closed boundaries; no forcedGC, cache flush or favorable delay. Device close success and all retained scalar counters must be zero for each live owner ID.',
 stopCondition:'One complete39cycle workload with39matched ready/retired owners, zero stale callbacks/resources in observed audio2 scope and original assertions passing.',
 limits:['Observer overhead unqualified','Current source JS build with pinned existing native binaries','UI/native allocation owners and memory calibration remain separate','Second physical endpoint deferred'],qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'contract.json'),JSON.stringify(contract,null,2)+'\n');
const buildLog=execFileSync(process.execPath,[driver],{cwd:process.cwd(),env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:target},windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024});
writeFileSync(join(out,'build.log'),buildLog);
assert(files(join(target,'renderer')).some(p=>p.endsWith('.js')&&readFileSync(p,'utf8').includes('r16AudioResidencySnapshot')));
const priorPath=resolve('artifacts/engine-functional/r16-current-audio-lifecycle/prepared-1tm0l1oi/prepared.json'),prior=readJson(priorPath);
const original=join(prior.windows[0].directory,'probe.mjs');assert.equal(hashFile(original),prior.hashes[original]);
const project=join(window,'project');mkdirSync(project);
const originalProject=join(prior.windows[0].directory,'project');let fixtureFiles=0;
for(const path of files(originalProject)){
 const local=relative(originalProject,path);if(local.split(/[\\/]/u).includes('.aigame'))continue;
 assert.equal(hashFile(path),prior.hashes[path],path);
 const destination=join(project,local);mkdirSync(resolve(destination,'..'),{recursive:true});cpSync(path,destination);fixtureFiles++;
 bindings[path]=hashFile(path);bindings[destination]=hashFile(destination);
}
assert.equal(fixtureFiles,77);
let actor=readFileSync(original,'utf8');const actorPatches=[];
function replace(before,after){assert.equal(actor.split(before).length,2,before);actor=actor.replace(before,after);actorPatches.push({before,after});}
const paths=actor.split('\n').find(line=>line.startsWith('const out='));
replace(paths,`const out=${JSON.stringify(window)},root=${JSON.stringify(project)},appRoot=${JSON.stringify(app)};`);
replace('for(let cycle=0;cycle<39;cycle++){','for(let cycle=0;cycle<39;cycle++){\n await js("window.r16AudioResidencyCycle("+cycle+")");');
replace("assert.equal(audioReady.starts,(cycle+1)*32);",`assert.equal(audioReady.starts,(cycle+1)*32);
 const residencyReady=await js('window.r16AudioResidencySnapshot()');
 const liveOwners=residencyReady.owners.filter(row=>!row.residency.closed);
 assert.equal(liveOwners.length,1);const audioOwner=liveOwners[0];assert.equal(audioOwner.cycle,cycle);
 assert.equal(audioOwner.residency.activeVoices,32);assert.equal(audioOwner.residency.retainedClips,4);
 assert.equal(audioOwner.residency.queuedUniqueClips,0);assert.equal(audioOwner.residency.pendingResourceLanes,0);
 assert.equal(audioOwner.residency.reservedBytes,0);assert.equal(audioOwner.residency.retainedDeviceOwners,1);
 assert(audioOwner.residency.residentBytes>0&&audioOwner.residency.residentBytes<=256*1024*1024);`);
replace("const audioClosed=await js('window.cycleAudio()');",`const audioClosed=await js('window.cycleAudio()');
 const residencyClosed=await js('window.r16AudioResidencySnapshot()');
 const retiredOwner=residencyClosed.retired.find(row=>row.id===audioOwner.id);
 assert(retiredOwner);assert.equal(retiredOwner.status,'FULFILLED');assert.equal(retiredOwner.cycle,cycle);
 for(const row of [...residencyClosed.owners,...residencyClosed.retired]){
  assert.equal(row.residency.closed,true);
  for(const[key,value]of Object.entries(row.residency))if(key!=='closed')assert.equal(value,0,'Unretired audio owner '+row.id+':'+key);
 }`);
replace('const sample={beforeCloseMain,','const sample={residencyReady,residencyClosed,audioOwnerId:audioOwner.id,beforeCloseMain,');
const entry=join(window,'probe.mjs');writeFileSync(entry,actor);
let reversed=actor;for(const patch of [...actorPatches].reverse())reversed=reversed.replace(patch.after,patch.before);
assert.equal(reversed,readFileSync(original,'utf8'));
const method=readJson(join(prior.windows[0].directory,'method.json'));
method.candidate=entry;method.candidateHash=hashFile(entry);method.source=original;method.sourceHash=hashFile(original);
method.scope='Original39cycle workload plus explicit bounded audio residency; no memory qualification.';
writeFileSync(join(window,'method.json'),JSON.stringify(method,null,2)+'\n');
writeFileSync(join(out,'patches.json'),JSON.stringify({build:patches,actor:actorPatches,observer:{source:sourcePath,sourceHash:hashFile(sourcePath),appended,transformed,transformedHash:hashFile(transformed)},reviewedSourceDelta:drift},null,2)+'\n');
for(const p of [process.argv[1],deliveryPath,admissionPath,observer,buildSource,original,priorPath,...files(app),...files(out).filter(p=>!p.startsWith(app)&&!p.startsWith(project))])bindings[resolve(p)]=hashFile(p);
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const prepared={identity:contract.identity,status:'PREPARED_NOT_EXECUTED',windows:[{repetition:1,mode:'off',directory:window,entry}],electron:prior.electron,node:prior.node,hashes:bindings,fixtureFiles,applicationRoot:app,qualification:'NOT_RUN',formalAdmission:false};
const preparedPath=join(out,'prepared.json');writeFileSync(preparedPath,JSON.stringify(prepared,null,2)+'\n');
console.log(JSON.stringify({prepared:preparedPath,fixtureFiles,bindings:Object.keys(bindings).length}));
