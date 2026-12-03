import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile,readJson} from './evidence.ts';

const base=resolve('artifacts/engine-functional/r18-studio-720p-collection');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'adapter-')),desktopPath=resolve('artifacts/engine-functional/r18-actual-viewport/prepared-KYuWsT/delivery.json'),desktop=readJson(desktopPath);
const observer=resolve('studio/electron/renderer/viewport-draw-observation.ts'),before=resolve('artifacts/engine-functional/R18/draw-geometry/run-QjpJl6/original-viewport-draw-observation.ts');
const bindings={};function bind(p,h=hashFile(p)){assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;}
for(const[p,h]of Object.entries({...desktop.sources,...desktop.hashes,...desktop.copied}))bind(resolve(p)===observer?before:p,h);
for(const p of[process.argv[1],desktopPath,observer,'docs/testing/R18-STUDIO-GEOMETRY-COLLECTION-v1.json'])bind(p);
function derive(source,edits,name){bind(source);let code=readFileSync(source,'utf8');for(const[a,b]of edits){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);}
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const path=join(out,name);writeFileSync(path,code);bind(path);return path;}
const source=resolve('scripts/engine/prepare-r18-studio-continuous-collection.mjs'),text=readFileSync(source,'utf8');
const wrapperBlock=text.slice(text.indexOf('writeFileSync(wrapper,`'),text.indexOf('const sourceHashes={}'));
const build=derive(source,[
 ["const old=readJson(profile.preparedDelivery.path)",`const old=readJson(${JSON.stringify(desktopPath)})`],
 ["const base=resolve('artifacts/engine-functional/r18-studio-continuous-collection')",`const base=resolve(${JSON.stringify(base)})`],
 ["artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json","artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json"],
 ["const ui=resolve('target/debug/ui-runtime-v2.exe')",`const ui=resolve(${JSON.stringify(join(desktop.applicationRoot,'target/debug/ui-runtime-v2.exe'))})`],
 ['observeViewportDraws(canvas);','observeViewportDraws(canvas,4200,{width:1280,height:720,devicePixelRatio:1});'],
 [wrapperBlock,"writeFileSync(wrapper,`import {app} from 'electron';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';let finalCount=0;globalThis.__r18CommitFinal=value=>{finalCount++;writeFileSync(process.env.R18_LEDGER,JSON.stringify({finalCount,report:value??null}));};await import(pathToFileURL(${JSON.stringify(join(app,'dist/electron/main/main.js'))}).href);`);\n"],
], 'build.mjs');
const built=spawnSync(process.execPath,[build],{encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024});
writeFileSync(join(out,'build-result.json'),JSON.stringify({status:built.status,stdout:built.stdout,stderr:built.stderr},null,2));assert.equal(built.status,0,built.stderr);
const result=JSON.parse(built.stdout.trim().split('\n').at(-1)),prepared=readJson(result.prepared);bind(result.prepared);
const geometryImport=`import {validateViewportGeometry,viewportGeometryExpression} from ${JSON.stringify(pathToFileURL(resolve('scripts/engine/r18-viewport-geometry.mjs')).href)};\n`;
const fit=`
 await click('.runtime-preview-toggle','展开预览');await wait('document.querySelector(".runtime-preview-toggle")?.getAttribute("aria-pressed")==="true"');
 state.geometryAttempts=[];
 for(let serial=0;serial<=4;serial++){
  await delay(250);const measured=await evaluate(viewportGeometryExpression),native=readJson(geometryPath);state.geometryAttempts.push({native,measured});save();
  assert.equal(native.status,'ACTUAL_WINDOW');assert.equal(native.serial,serial);
  if(measured.width===1280&&measured.height===720){validateViewportGeometry(measured);state.viewport=measured;state.geometry=native;break;}
  assert(serial<4,'720P_NOT_REACHED');writeFileSync(requestPath,JSON.stringify({serial:serial+1,width:native.content.width+1280-measured.width,height:native.content.height+720-measured.height}));
  const until=performance.now()+3000;while(performance.now()<until){await delay(25);if(readJson(geometryPath).serial===serial+1)break;}
 }
 assert(state.viewport);const b=state.geometry.bounds,a=state.geometry.display.workArea;
 assert(b.x>=a.x&&b.y>=a.y&&b.x+b.width<=a.x+a.width&&b.y+b.height<=a.y+a.height);
`;
const actorSource=resolve('scripts/engine/check-r18-studio-continuous-collection.mjs');
const actor=derive(actorSource,[
 ["const preparedPath=",geometryImport+"const preparedPath="],
 ["const geometryPath=join(out,'geometry.json')","const requestPath=join(out,'request.json');writeFileSync(requestPath,JSON.stringify({serial:0,width:2000,height:1280}));\nconst geometryPath=join(out,'geometry.json')"],
 ['R18_GEOMETRY:geometryPath','R18_GEOMETRY:geometryPath,R18_GEOMETRY_REQUEST:requestPath,R18_GEOMETRY_RESPONSE:geometryPath,R18_CANDIDATE_BOOTSTRAP:p.bootstrap'],
 ["'studio-continuous-collection','ORDINARY_WORKBENCH_DRAW_LEDGER_COLLECTION_NOT_PRESENTATION_QUALIFICATION'","'studio-720p-collection','GEOMETRY_BOUND_DRAW_LEDGER_NOT_PRESENTATION_QUALIFICATION'"],
 ["assert.equal(state.geometry.scaleFactor,1);assert.equal(state.geometry.content.width,1280);assert.equal(state.geometry.content.height,720);","assert.equal(state.geometry.display.scaleFactor,1);assert.equal(target.url,"+JSON.stringify(pathToFileURL(join(prepared.app,'dist/electron/renderer/index.html')).href)+");"],
 [' state.beforeProcesses=snapshot();',fit+' state.beforeProcesses=snapshot();'],
 ["state.draws=await evaluate('window.__r18Draws.report()');state.finalPaused=await command('runtime.pause');","state.draws=await evaluate('window.__r18Draws.report()');assert.equal(state.draws.geometry.width,1280);assert.equal(state.draws.geometry.height,720);assert.equal(state.draws.geometry.devicePixelRatio,1);assert(state.draws.geometry.checks>=8400);state.finalPaused=await command('runtime.pause');state.finalViewport=await evaluate(viewportGeometryExpression);validateViewportGeometry(state.finalViewport);"],
 ],'capture.mjs');
const seedProfile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');bind(seedProfile.sourceJourney.path,seedProfile.sourceJourney.sha256);
const cells=[];
for(const seed of readJson(seedProfile.sourceJourney.path)){
 const project=join(out,'projects',seed.id),sourceHashes={...prepared.sourceHashes};
 for(const[name,h]of Object.entries(seed.completedSource)){const from=join(seed.root,name),to=join(project,name);bind(from,h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);sourceHashes[to]=h;}
 const wrapper=resolve('scripts/engine/r18-viewport-window-main.mjs');bind(wrapper);
 const path=join(out,seed.id+'.json');writeFileSync(path,JSON.stringify({...prepared,project,projectHashes:seed.completedSource,sourceHashes,bootstrap:prepared.entry,entry:wrapper,preset:seed.id,artifactHashes:{...prepared.artifactHashes,[wrapper]:hashFile(wrapper)}},null,2));bind(path);
 cells.push({preset:seed.id,actor,prepared:path});
}
const manifest={identity:'r18-studio-720p-collection-prepared/1',out,prepared:result.prepared,cells,bindings,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'manifest.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify({manifest:join(out,'manifest.json'),cells}));
