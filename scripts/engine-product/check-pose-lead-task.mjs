import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const path=resolve(process.argv[2]),manifest=JSON.parse(readFileSync(path,'utf8')),row=manifest.sources.find(r=>r.path.endsWith('webgl3d-renderer.ts'));
assert.equal(hashFile(row.path),row.originalSha256);assert.equal(hashFile(row.candidate),row.sha256);
const code=readFileSync(row.candidate,'utf8'),start=code.indexOf('export function prepareWebGl3DPresentation('),end=code.indexOf('function* drawWebGl3DTransaction(',start);assert(start>0&&end>start);
const names=['pendingPresentations','replacePendingInputPresentation','presentationScope','preparePendingWebGl3DPresentation','completedPictures','ownedContexts','samePresentationSources','startPreparedControllerModels','nextPresentations','completePreviousDraw','drawWebGl3DTransaction','composites','preservedContexts','cancelWebGlPresentation'];
const factory=runInNewContext(ts.transpileModule(`(function(ctx){const {${names.join(',')}}=ctx;${code.slice(start,end).replace('export ','')}return prepareWebGl3DPresentation;})`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);
function setup(){
 const events=[],canvas={width:1280,height:720},owner={},payload={controller:{}},snapshot={payload,tick:3},input={canvas,presentationOwner:owner,snapshot,presentationEpoch:{},width:1280,height:720,pixelRatio:1};
 const gl={isContextLost:()=>false},previous={input:{...input},scope:'scope'};
 const ctx={pendingPresentations:new Map(),replacePendingInputPresentation:()=>events.push('replace'),presentationScope:()=> 'scope',preparePendingWebGl3DPresentation:()=>{events.push('continue');return'pending';},completedPictures:new Map([[canvas,previous]]),ownedContexts:new Map([[canvas,gl]]),samePresentationSources:()=>true,startPreparedControllerModels:()=>events.push('submit'),nextPresentations:new Set(),completePreviousDraw:()=>{events.push('main-poll');return false;},drawWebGl3DTransaction:()=>{throw Error('EARLY_NEW_TRANSACTION');},composites:new Map(),preservedContexts:new Map([[gl,true]]),cancelWebGlPresentation:()=>events.push('cancel')};
 return{events,input,ctx,run:factory(ctx)};
}
await runEngineGate('N08','engine-product-development/1','pose-lead-task','EXISTING_PREPARATION_TASK_ADMISSION_AND_UNCHANGED_SNAPSHOT',[
 {id:'unchanged-snapshot-submits-before-idle-without-new-task-or-visible-draw',run(){const s=setup();assert.equal(s.run(s.input),'idle');assert.deepEqual(s.events,['submit']);return{events:s.events};}},
 {id:'new-snapshot-submits-before-original-main-backpressure-poll',run(){const s=setup(),input={...s.input,snapshot:{...s.input.snapshot,tick:4},presentationEpoch:{}};assert.equal(s.run(input),'pending');assert.deepEqual(s.events,['submit','main-poll']);assert(s.ctx.nextPresentations.has(input.canvas));return{events:s.events};}},
 {id:'unpublished-current-frame-continues-without-starting-future-gpu-work',run(){const s=setup();s.ctx.pendingPresentations.set(s.input.canvas,{});assert.equal(s.run(s.input),'pending');assert.deepEqual(s.events,['replace','continue']);return{events:s.events};}},
 {id:'owner-source-scope-size-device-and-cold-mismatches-do-not-submit',run(){let cases=0;for(const change of [s=>{s.input.presentationOwner={};},s=>{s.ctx.completedPictures.get(s.input.canvas).scope='changed';},s=>{s.ctx.samePresentationSources=()=>false;s.run=factory(s.ctx);},s=>{s.input.canvas.width=2;},s=>{s.ctx.ownedContexts.get(s.input.canvas).isContextLost=()=>true;},s=>s.ctx.completedPictures.clear()]){const s=setup();change(s);assert.equal(s.run(s.input),'idle');assert.deepEqual(s.events,[]);cases++;}return{cases};}},
],[import.meta.filename,path,manifest.contract,row.path,row.candidate]);
