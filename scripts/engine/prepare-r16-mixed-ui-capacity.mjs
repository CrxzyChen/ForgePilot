import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,relative} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r16-mixed-ui-capacity');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-')),app=join(out,'app'),window=join(out,'studio');mkdirSync(app);mkdirSync(window);
const receiptPath=resolve('artifacts/engine-functional/r16-workbench-audio-capacity/verified-1pgypylh/record.json');
assert.equal(hashFile(receiptPath),'0b49ae8631bb0fec64362338669f154786a2c88666663295c284cff1cbe99a04');
const receipt=readJson(receiptPath),priorPath=resolve('artifacts/engine-functional/r16-workbench-audio-capacity/prepared-2Nz5I3/prepared.json'),prior=readJson(priorPath);
assert.equal(hashFile(priorPath),receipt.bindings[priorPath]);
const admissionPath=resolve('artifacts/engine-functional/r16-ui-capacity/unit-admission-6kqjiyuz/record.json');
assert.equal(hashFile(admissionPath),'011e88516065e28e9492ac4a87cecad26b91259e4299cbb665a4ce6cf195957b');
const admission=readJson(admissionPath),bindings={},reviewedSourceDelta=[];
const baseline=readJson('artifacts/engine-functional/R16/ui-capacity-peaks/run-g72mjy/result.json');
const changedSources=['native-ui-resources-v2.ts','native-ui-glyph-cache-v2.ts','native-ui-surface-v2.ts','native-ui-view-v2.ts'].map(n=>resolve('studio/electron/renderer',n));
for(const row of admission.coverage){
 assert.equal(hashFile(row.path),row.sha256);const report=readJson(row.path);
 assert.equal(report.status,'PASS');assert.equal(report.failures.length,0);assert.equal(report.skips.length,0);
 assert.deepEqual(report.cases.map(c=>c.id),row.caseIds);bindings[resolve(row.path)]=row.sha256;
 for(const[p,h]of Object.entries(report.hashes)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
 for(const[p,h]of Object.entries(report.artifactHashes)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
}
// Reuse the previous native installation; rebuild all JS from unchanged current sources.
for(const[p,h]of Object.entries(prior.hashes)){
 const actual=hashFile(p);if(actual!==h){assert(changedSources.includes(resolve(p)),p);assert.equal(h,baseline.hashes[relative(process.cwd(),p).replaceAll('\\','/')]);assert.equal(actual,bindings[resolve(p)]);reviewedSourceDelta.push({path:p,before:h,after:actual});}bindings[p]=actual;
}
for(const e of readdirSync(prior.applicationRoot,{withFileTypes:true})){
 if(e.name!=='dist')cpSync(join(prior.applicationRoot,e.name),join(app,e.name),{recursive:true});
}
const files=dir=>readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const buildSource=resolve('scripts/build-electron.mjs'),observer=resolve('scripts/engine/r16-ui-capacity-observer.mjs');
const source=resolve('studio/electron/renderer/native-ui-view-v2.ts');
const appended='\nimport {observeUiOwner as __observeUiOwner} from '+JSON.stringify(observer.replaceAll('\\','/'))+';\n__observeUiOwner(NativeUiViewV2);\n';
let build=readFileSync(buildSource,'utf8');const buildPatches=[];
function edit(before,after){assert.equal(build.split(before).length,2,before);build=build.replace(before,after);buildPatches.push({before,after});}
for(const name of ['mikktspace-bundle-plugin','copy-installed-authoring-fixtures'])edit("from './"+name+".mjs'",'from '+JSON.stringify(pathToFileURL(resolve('scripts',name+'.mjs')).href));
edit('plugins: [react()],',`plugins: [{name:'r16-private-ui-owners',enforce:'pre',transform(code,id){if(resolve(id)!==${JSON.stringify(source)})return null;return {code:code+${JSON.stringify(appended)},map:null};}},react()],`);
const buildPath=join(out,'build.mjs');writeFileSync(buildPath,build);
writeFileSync(join(out,'instrumented-view.ts'),readFileSync(source,'utf8')+appended);
const contract={identity:'r16-mixed-ui-capacity/1',status:'FROZEN_BEFORE_COLLECTION',originalCases:['P85-01-C4','P86-02-C2'],
 parents:1,warmupCycles:9,measuredCycles:30,distinctFramesPerCycle:120,voices:32,uiItems:200,
 purpose:'Collect image/glyph lifetime capacity in one current ordinary mixed workload. Prior boundary-only records cannot establish transient peaks. Preserve the original39cycles/40assertions and frozen workload; not process-memory qualification.',
 observer:'At most128weak view references and256detached scalar completion records. Original start/dispose promise identities preserved. Explicit work getter at ready/closed boundaries only, no recurring per-frame scan.',
 acceptance:'39matched ready/fulfilled-dispose UI owners; live surface/text/image/font positive controls; closed surface/spare nodes,glyph entries/bytes/leases/metric contexts/metric pairs/measurement pixels,image entries/decoded bytes,registered font owners,input pending and viewport active/pending all zero. Original actor assertions and pixel pairs remain intact.',
 limits:['One parent, not three-repetition qualification','JS wrappers may survive naturally; no forced GC or zero-wrapper demand','Single immutable pinned font cache is expected','Logical image/glyph peaks only; surface canvases, driver allocations, full memory trend and observer neutrality remain separate','Deferred GPU and physical audio endpoint untouched'],qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'contract.json'),JSON.stringify(contract,null,2)+'\n');
const log=execFileSync(process.execPath,[buildPath],{cwd:process.cwd(),env:{...process.env,AIGAME_STUDIO_BUILD_OUTPUT:join(app,'dist/electron')},windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024});writeFileSync(join(out,'build.log'),log);
assert(files(join(app,'dist/electron/renderer')).some(p=>p.endsWith('.js')&&readFileSync(p,'utf8').includes('r16UiOwnerSnapshot')));
const original=resolve('artifacts/engine-functional/r16-current-audio-lifecycle/prepared-1tm0l1oi/studio/probe.mjs');
assert.equal(hashFile(original),receipt.bindings[original]);
const oldProject=join(prior.windows[0].directory,'project'),project=join(window,'project');mkdirSync(project);let fixtureFiles=0;
for(const p of files(oldProject)){
 const local=relative(oldProject,p);if(local.split(/[\\/]/u).includes('.aigame'))continue;
 assert.equal(hashFile(p),receipt.bindings[p]);const dest=join(project,local);mkdirSync(resolve(dest,'..'),{recursive:true});cpSync(p,dest);bindings[dest]=hashFile(dest);fixtureFiles++;
}assert.equal(fixtureFiles,77);
let actor=readFileSync(original,'utf8');const actorPatches=[];
function replace(before,after){assert.equal(actor.split(before).length,2,before);actor=actor.replace(before,after);actorPatches.push({before,after});}
replace(actor.split('\n').find(l=>l.startsWith('const out=')),`const out=${JSON.stringify(window)},root=${JSON.stringify(project)},appRoot=${JSON.stringify(app)};`);
replace('for(let cycle=0;cycle<39;cycle++){','for(let cycle=0;cycle<39;cycle++){\n await js("window.r16UiOwnerCycle("+cycle+")");');
replace('const beforeCloseTree=await tree(',`const uiReady=await js('window.r16UiOwnerSnapshot()');
 const uiLive=uiReady.owners.filter(row=>!row.work.closed);assert.equal(uiLive.length,1);const uiOwner=uiLive[0];assert.equal(uiOwner.cycle,cycle);
 assert.equal(uiOwner.work.resources.ready,true);assert.equal(uiOwner.work.resources.images,1);assert.equal(uiOwner.work.resources.decodedBytes,1024);
 assert.equal(uiOwner.capacity.resources.version,'native-ui-image-capacity/1');assert.equal(uiOwner.capacity.glyphs.version,'native-ui-glyph-capacity/1');
 assert.equal(uiOwner.work.resources.sharedFont.registeredOwners,1);assert.equal(uiOwner.work.surface.nodes,24);assert(uiOwner.work.surface.glyphs.entries>0);
 const beforeCloseTree=await tree(`);
replace("const audioClosed=await js('window.cycleAudio()');",`const audioClosed=await js('window.cycleAudio()');
 const uiClosed=await js('window.r16UiOwnerSnapshot()');
 const uiRetired=uiClosed.retired.find(row=>row.id===uiOwner.id);assert(uiRetired);assert.equal(uiRetired.status,'FULFILLED');assert.deepEqual(uiRetired.capacity.resources.peaks,uiOwner.capacity.resources.peaks);assert.deepEqual(uiRetired.capacity.glyphs.peaks,uiOwner.capacity.glyphs.peaks);
 for(const row of [...uiClosed.owners,...uiClosed.retired]){
  const w=row.work;assert.equal(w.closed,true);assert.equal(w.sequence,null);
  for(const key of ['nodes','spareNodes'])assert.equal(w.surface[key],0);
  for(const key of ['entries','bytes','leases','metricContexts','metricPairs','measurementPixels'])assert.equal(w.surface.glyphs[key],0);
  assert.equal(w.resources.closed,true);assert.equal(w.resources.ready,false);assert.equal(w.resources.fontRegistered,false);
  assert.equal(w.resources.images,0);assert.equal(w.resources.decodedBytes,0);assert.equal(w.resources.sharedFont.registeredOwners,0);
  assert.equal(w.resources.sharedFont.pendingLoads,0);assert.equal(w.input.pending,0);assert.equal(w.viewport.closed,true);assert.equal(w.viewport.active,0);assert.equal(w.viewport.pending,0);
 }`);
replace('const sample={beforeCloseMain,','const sample={uiReady,uiClosed,uiOwnerId:uiOwner.id,beforeCloseMain,');
let reversed=actor;for(const patch of [...actorPatches].reverse())reversed=reversed.replace(patch.after,patch.before);assert.equal(reversed,readFileSync(original,'utf8'));
const entry=join(window,'probe.mjs');writeFileSync(entry,actor);
const method=readJson(join(prior.windows[0].directory,'method.json'));Object.assign(method,{source:original,sourceHash:hashFile(original),candidate:entry,candidateHash:hashFile(entry),scope:contract.purpose});writeFileSync(join(window,'method.json'),JSON.stringify(method,null,2)+'\n');
writeFileSync(join(out,'patches.json'),JSON.stringify({build:buildPatches,actor:actorPatches,observer:{source,sourceHash:hashFile(source),appended},currentUiCapacityAdmission:admissionPath,reviewedSourceDelta},null,2)+'\n');
for(const p of [process.argv[1],receiptPath,priorPath,admissionPath,'artifacts/engine-functional/R16/ui-capacity-peaks/run-g72mjy/result.json',observer,buildSource,...files(app),...files(out).filter(p=>!p.startsWith(app)&&!p.startsWith(project))])bindings[resolve(p)]=hashFile(p);
const prepared={identity:contract.identity,status:'PREPARED_NOT_EXECUTED',windows:[{repetition:1,mode:'off',directory:window,entry}],electron:prior.electron,node:prior.node,hashes:bindings,fixtureFiles,applicationRoot:app,qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'prepared.json');writeFileSync(path,JSON.stringify(prepared,null,2)+'\n');console.log(JSON.stringify({prepared:path,bindings:Object.keys(bindings).length}));
