import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativePreviewService } from '../../studio/workspace/native-preview-service.ts';
const output=mkdtempSync(resolve('artifacts/engine-product/N08/native-preview-service-'));
const options={projectRoot:resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/fixture/mixed'),executable:resolve('target/release/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const report={status:'RUNNING',options,cases:[]};
let service;
async function check(name,body){const row={name,status:'RUNNING',evidence:[]};report.cases.push(row);await body(row.evidence);row.status='PASS';}
try {
 service=new NativePreviewService(options);
 await check('ordinary-preparation-controls-and-close',async e=>{
   const started=await service.execute('player.preview.start',{});e.push(started);assert.equal(started.status,'running');assert(started.projectRevision);
   await assert.rejects(service.execute('player.preview.start',{}),x=>x.code==='NATIVE_PREVIEW_BUSY');
   await delay(800);const paused=await service.execute('player.preview.pause',{});e.push(paused);assert.equal(paused.status,'paused');
   const step=await service.execute('player.preview.step',{});e.push(step);assert.equal(step.tick,paused.tick+1);
   await service.execute('player.preview.resume',{});await delay(200);
   const resumed=await service.execute('player.preview.status',{});assert(resumed.tick>step.tick);
   const stopped=await service.execute('player.preview.stop',{});e.push(stopped);assert.equal(stopped.status,'stopped');assert(stopped.processRetired);assert(stopped.terminal);assert.equal(stopped.forced,false);
 });
 await check('restart-retains-single-owner',async e=>{
   const first=await service.execute('player.preview.start',{});e.push(first);
   const next=await service.execute('player.preview.restart',{});e.push(next);assert.notEqual(next.owner,first.owner);assert.equal(next.status,'running');
   const stopped=await service.execute('player.preview.stop',{});e.push(stopped);assert.equal(stopped.status,'stopped');assert(stopped.terminal);assert(!stopped.forced);
 });
 await check('cancel-during-preparation',async e=>{
   const pending=service.execute('player.preview.start',{});const rejected=assert.rejects(pending,x=>x.code==='NATIVE_PREVIEW_CANCELLED');
   await delay(10);const stopped=await service.execute('player.preview.stop',{});await rejected;e.push(stopped);assert.equal(stopped.status,'stopped');assert.equal(stopped.error,null);assert(stopped.processRetired);assert(!stopped.forced);
 });
 await check('invalid-scene-is-not-fallback',async e=>{
   await assert.rejects(service.execute('player.preview.start',{scene:'scenes/missing.scene.json'}));const state=service.snapshot();e.push(state);assert.equal(state.status,'failed');assert(state.processRetired);assert.equal(state.terminal,null);
 });
 await check('dispose-rejects-future-commands',async e=>{
   await service.execute('player.preview.start',{});await service.dispose();const state=service.snapshot();e.push(state);assert(state.processRetired);assert(state.terminal);assert(!state.forced);
   await assert.rejects(service.execute('player.preview.start',{}),x=>x.code==='NATIVE_PREVIEW_DISPOSED');
 });
 report.status='PASS_LIFECYCLE_NOT_PERFORMANCE';
} catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{if(service)await service.dispose().catch(error=>{report.disposalError=String(error);process.exitCode=1;});writeFileSync(join(output,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({output,status:report.status,error:report.error}));}
