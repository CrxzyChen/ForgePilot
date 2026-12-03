import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runInNewContext} from 'node:vm';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const path=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(path,'utf8'));
for(const r of manifest.sources){assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);}
const renderer=manifest.sources.find(r=>r.path.endsWith('webgl3d-renderer.ts')),cadence=manifest.sources.find(r=>r.path.endsWith('selected-animation-cadence.ts'));
const code=readFileSync(renderer.candidate,'utf8'),source=readFileSync(renderer.path,'utf8').replaceAll('\r\n','\n');
const oldPath=resolve('artifacts/engine-product/N08/pose-lead-candidate-xKBNCK/manifest.json'),old=JSON.parse(readFileSync(oldPath,'utf8'));
const prior=old.sources.find(r=>r.path.endsWith('webgl3d-renderer.ts'));assert.equal(hashFile(prior.candidate),prior.sha256);
function expression(s){const start=s.indexOf('consumePrepared=preparedController.owner');assert(start>0);return s.slice(start+'consumePrepared='.length,s.indexOf(';',start));}
const compile=s=>runInNewContext('(function(preparedController,input,presentationScope,selectedPresenter){return '+expression(s)+';})');
const consume=compile(code),before=compile(readFileSync(prior.candidate,'utf8'));
const{SelectedAnimationCadence}=await import(pathToFileURL(cadence.candidate).href);
const actors=tick=>Array.from({length:32},(_,i)=>({actor:'animation-instance:actor-'+i,revision:'source-and-control-1',distance:40,playing:true,tick}));
function setup(change=()=>{}){const c=new SelectedAnimationCadence();let token;for(let f=0;f<4;f++){c.begin(f,actors(f));token=c.prepareNext()??token;c.commit();}assert(token);
 const owner={},prepared={token,owner,scope:'scope',inputRevision:'input-1'},input={presentationOwner:owner,scope:'scope',inputPresentationRevision:'input-2',snapshot:{tick:4}},rows=actors(4);
 const s={c,prepared,input,rows};change(s);s.decisions=c.begin(4,rows);return s;}
await runEngineGate('N08','engine-product-development/1','pose-dependency','GLOBAL_INPUT_REVISION_VERSUS_POSE_DEPENDENCIES',[
 {id:'changed-global-input-keeps-valid-older-pose-with-current-whole-frame-input',run(){const s=setup();assert.equal(before(s.prepared,s.input,i=>i.scope,s.c&&{cadence:s.c}),false);assert(consume(s.prepared,s.input,i=>i.scope,{cadence:s.c}));assert([...s.decisions.values()].every(d=>d.refresh&&d.sampledTick===3));assert.equal(s.input.snapshot.tick,4);assert.equal(s.input.inputPresentationRevision,'input-2');s.c.commit();assert(s.c.observations().every(r=>r.poseFrame===3&&r.clockTick===4));return{actors:32,sourceTick:3,currentTick:4,sourceAge:1};}},
 {id:'actual-owner-scope-actor-control-distance-playing-and-token-gates-remain',run(){let cases=0;for(const change of [s=>{s.input.presentationOwner={};},s=>{s.input.scope='replaced-resource';},s=>{s.rows[0].revision='changed-action';},s=>{s.rows[0].distance=10;},s=>{s.rows[0].playing=false;},s=>{s.rows.pop();},s=>{s.prepared.token={};}]){const s=setup(change);assert.equal(consume(s.prepared,s.input,i=>i.scope,{cadence:s.c}),false);s.c.discardPrepared();s.c.abort();cases++;}return{cases};}},
 {id:'ordinary-whole-frame-input-cutover-is-byte-identical',run(){const begin='/** One newer committed-input cutover',end='/** Continue only an existing candidate.';const section=s=>{const a=s.indexOf(begin),b=s.indexOf(end,a);assert(a>0&&b>a);return s.slice(a,b);};assert.equal(section(code),section(source));assert(section(code).includes('pending.input.inputPresentationRevision!==revision'));assert(section(code).includes('pending.task.return([])'));return{sourceBytes:section(source).length,wholeFrameCancellation:'unchanged'};}},
 {id:'cadence-and-controller-implementations-reuse-current-byte-identical-evidence',run(){for(const name of ['selected-animation-cadence.ts','webgl-controller-model-resource.ts']){const a=old.sources.find(r=>r.path.endsWith(name)),b=manifest.sources.find(r=>r.path.endsWith(name));assert.equal(hashFile(a.candidate),a.sha256);assert.equal(a.sha256,b.sha256);}return{unchangedModules:2,currentCases:'original3cadence +4pose-lead'};}},
],[import.meta.filename,path,manifest.contract,oldPath,prior.candidate,...manifest.sources.flatMap(r=>[r.path,r.candidate])]);
