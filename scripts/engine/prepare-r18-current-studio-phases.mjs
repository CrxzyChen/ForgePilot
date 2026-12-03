import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from './evidence.ts';

const parent=resolve('scripts/engine/prepare-r18-studio-phases.mjs');
let code=readFileSync(parent,'utf8');
const base=resolve('artifacts/engine-functional/r18-current-studio-phases');mkdirSync(base,{recursive:true});
const driverRoot=mkdtempSync(join(base,'driver-')),edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('import {mkdirSync,mkdtempSync,readFileSync,writeFileSync}', 'import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync}');
replace("'../mikktspace-bundle-plugin.mjs'",JSON.stringify(pathToFileURL(resolve('scripts/mikktspace-bundle-plugin.mjs')).href));
replace("import {hashFile,readJson} from './evidence.ts';",'import {hashFile,readJson} from '+JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)+';');
replace("'../r10/architecture-inventory.ts'",JSON.stringify(pathToFileURL(resolve('scripts/r10/architecture-inventory.ts')).href));
const start=code.indexOf('const profilePath='),end=code.indexOf("const source=resolve('studio/workspace/runtime-control-service.ts');");
assert(start>0&&end>start);
const header=String.raw`const profilePath=resolve('docs/testing/R18-CURRENT-STUDIO-PHASES-v1.json'),profile=readJson(profilePath);
assert.equal(hashFile(profile.baseline),profile.baselineSha256);
const priorPath=resolve('artifacts/engine-functional/r18-studio-collector-cost/prepared-Bt34pW/prepared.json'),prior=readJson(priorPath);
const repairPath=resolve(profile.repair),repair=readJson(repairPath);
assert.equal(repair.status,'PASS_PRIVATE_RECEIVER_WORK_AND_SEMANTICS');
const epochs=new Map(repair.sourceEpochs.map(row=>[resolve(row.source),row]));
const originalBindings={},reviewedChanges=[];
for(const[p,h]of Object.entries(prior.sourceHashes)){
 const actual=hashFile(p);
 if(actual!==h){const row=epochs.get(resolve(p));assert(row,p);assert.equal(row.before.sha256,h);assert.equal(row.after.sha256,actual);reviewedChanges.push({path:p,oldSha256:h,currentSha256:actual});}
 originalBindings[p]=actual;
}
assert.equal(reviewedChanges.length,4);
for(const[p,h]of Object.entries(prior.artifactHashes)){assert.equal(hashFile(p),h,p);originalBindings[p]=h;}
for(const p of[priorPath,repairPath,profilePath,profile.baseline,resolve('scripts/engine/prepare-r18-current-studio-phases.mjs')])originalBindings[p]=hashFile(p);
const originalProfile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');
const workerDetail=true,uiDetail=true,mixedReuse=false;
const base=resolve('artifacts/engine-functional/r18-current-studio-phases');
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app');cpSync(prior.app,app,{recursive:true});
const prepared={applicationRoot:app,runtimeExecutable:prior.electron,sources:{...originalBindings},copied:{},hashes:{}};
const target=join(app,'dist/electron','r18-phases-'+out.split(/[\\/]/u).at(-1));
`;
const oldHeader=code.slice(start,end);code=code.slice(0,start)+header+code.slice(end);edits.push({before:oldHeader,after:header});
replace("const bundleEntry=join(out,'entry.ts');", "await rendererPhases(out,prepared,overrides,originalBindings);\nconst bundleEntry=join(out,'entry.ts');");
replace("actorReplace(\"'r18-workbench-long-run/1'\",\"'r18-studio-phase-diagnostic/1'\");", "actorReplace(\"'r18-workbench-long-run/1'\",\"'r18-current-studio-phase-diagnostic/1'\");");
replace("actorReplace(\"'artifacts/engine-functional/r18-workbench-long-run'\",\"'artifacts/engine-functional/r18-studio-phases'\");", "actorReplace(\"'artifacts/engine-functional/r18-workbench-long-run'\",\"'artifacts/engine-functional/r18-current-studio-phases'\");");
const actorInjection=String.raw`
actorReplace("await delay(30000);", "row.phaseWindowStart=await command('runtime.read_state');await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await cdp.call('Profiler.start');await delay(30000);const cpu=await cdp.call('Profiler.stop');await cdp.call('Profiler.disable');row.phaseWindowEnd=await command('runtime.read_state');assert(cpu.profile.samples.length<=100000);const cpuText=JSON.stringify(cpu.profile);assert(Buffer.byteLength(cpuText)<=64*1024*1024);const cpuPath=join(folder,'renderer-cpu.json');writeFileSync(cpuPath,cpuText);artifacts.push(cpuPath);row.rendererCpu={path:cpuPath,sha256:hashFile(cpuPath)};");
actorReplace("await closeProject();row.nativeRetirement=", "const rendererPhases=await evaluate('globalThis.__r18RendererPhases');assert(rendererPhases&&rendererPhases.overflow===0);const rendererPhasePath=join(folder,'renderer-phases.json');writeFileSync(rendererPhasePath,JSON.stringify(rendererPhases));artifacts.push(rendererPhasePath);row.rendererPhases={path:rendererPhasePath,sha256:hashFile(rendererPhasePath)};await closeProject();row.nativeRetirement=");
actorReplace("for(const x of p.processes)if(x.status==='MEASURED')owned.set(x.pid+':'+x.birth,{pid:x.pid,birth:x.birth,name:x.name});return p;", "for(const x of p.processes)if(x.status==='MEASURED'){owned.set(x.pid+':'+x.birth,{pid:x.pid,birth:x.birth,name:x.name});if(x.name.toLowerCase()==='game-runtime.exe'){const image=JSON.parse(execFileSync('python',['-c','import sys,json,psutil; p=psutil.Process(int(sys.argv[1])); print(json.dumps(dict(executable=p.exe(),birth=p.create_time())))',String(x.pid)],{encoding:'utf8',windowsHide:true,timeout:10000}));assert.equal(image.birth,x.birth);assert(resolve(image.executable).toLowerCase().startsWith(resolve(prepared.applicationRoot).toLowerCase()+String.fromCharCode(92)));assert.equal(hashFile(image.executable),prepared.nativeRuntime.sha256);x.executable=image.executable;x.sha256=prepared.nativeRuntime.sha256;}}return p;");
actorReplace("row.startImage=await screenshot('start');", "row.canvas=await evaluate('(()=>{const c=document.querySelector(\".game-runtime-editor .engine-viewport-webgl\");return c?{width:c.width,height:c.height,rect:c.getBoundingClientRect().toJSON(),dpr:devicePixelRatio}:null;})()');row.startImage=await screenshot('start');");
const actorOutput=join(out,'actor.mjs');writeFileSync(actorOutput,actor);`;
replace("const actorOutput=join(out,'actor.mjs');writeFileSync(actorOutput,actor);",actorInjection);
const deliveryStart=code.indexOf('let executionPrepared=originalProfile.preparedDelivery;');
const deliveryEnd=code.indexOf('writeFileSync(diagnosticProfile,',deliveryStart);assert(deliveryStart>0&&deliveryEnd>deliveryStart);
const deliveryHeader=String.raw`const delivery={...prepared,nativeRuntime:prior.runtime,sources:{...originalBindings},copied:{},hashes:Object.fromEntries(walk(app).map(p=>[p,hashFile(p)])),scope:'Fresh current main/native-session-worker/renderer in a private copy. Other copied helpers retain prior build scope; pinned Release runtime; diagnostic only.'};
const deliveryPath=join(out,'delivery.json');writeFileSync(deliveryPath,JSON.stringify(delivery,null,2)+'\n');
const executionPrepared={path:deliveryPath,sha256:hashFile(deliveryPath)};
`;
edits.push({before:code.slice(deliveryStart,deliveryEnd),after:deliveryHeader});code=code.slice(0,deliveryStart)+deliveryHeader+code.slice(deliveryEnd);
code=`import {rendererPhases} from ${JSON.stringify(pathToFileURL(resolve('scripts/engine/prepare-r18-renderer-phases.mjs')).href)};\n`+code;
const driver=join(driverRoot,'prepare.mjs');writeFileSync(driver,code);
writeFileSync(join(driverRoot,'generation.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),driver,driverSha256:hashFile(driver),edits},null,2));
execFileSync(process.execPath,[driver],{stdio:'inherit',windowsHide:true});
