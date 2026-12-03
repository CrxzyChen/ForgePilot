import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {runEngineGate,hashFile} from '../engine/evidence.ts';
import {createControllerAttachmentProjectFixture} from '../engine/controller-attachment-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/raf-shadow-barrier-')),files=[],source=resolve('scripts/fixtures/controller-viewport-capture.ts');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("import {join,resolve} from 'node:path';","import {join,resolve,dirname} from 'node:path';");
const plugin="...(frozenRenderer?{plugins:[{name:'frozen-original-presentation-reference',setup(api){api.onResolve({filter:/webgl3d-renderer\\.ts$/},()=>({path:resolve(frozenRenderer)}))}}]}:{})";
const hook=String.raw`
;(globalThis as any).__shadowBarrier={
 pending:(c:HTMLCanvasElement)=>pendingPresentations.get(c),
 prepare:preparePendingWebGl3DPresentation,cancel:cancelWebGlPresentation,
 numeric:(c:HTMLCanvasElement)=>{const gl=ownedContexts.get(c);return gl?numericOwners.get(gl)?.matrices.report():undefined;}
};`;
replace(plugin,`plugins:[{name:'actual-shadow-ready-barrier',setup(api){api.onLoad({filter:/webgl3d-renderer\\.ts$/},args=>{let contents=readFileSync(args.path,'utf8');const marker="    let step=pending.task.next();";assert.equal(contents.split(marker).length,2);contents=contents.replace(marker,"    if(globalThis.__holdShadowBarrier&&pending.input.snapshot.tick===121&&pending.stage==='draw-ready')return{status:'pending'};"+marker);const barrier="    if(!step.done&&step.value==='draw-ready')step=pending.task.next();";assert.equal(contents.split(barrier).length,2);contents=contents.replace(barrier,"    if(!step.done&&step.value==='draw-ready'&&globalThis.__holdShadowBarrier&&pending.input.snapshot.tick===121){pending.stage='draw-ready';return{status:'pending'};}"+barrier);return{contents:contents+${JSON.stringify(hook)},loader:'ts',resolveDir:dirname(args.path)};});}}]`);
const exercise=String.raw`
const normalShadowDraw=window.drawNext;let shadowRequests=0;globalThis.__holdShadowBarrier=true;
window.drawNext=async()=>{
 if(++shadowRequests!==2)return normalShadowDraw();
 await baselineCapture;const expected=await window.controllerFrames.capture(),published=canvas().dataset.renderTick;
 current=JSON.parse(await window.controllerFrames.next());render();
 const api=globalThis.__shadowBarrier;
 for(let i=0;api.pending(canvas())?.stage!=='draw-ready';i++){if(i>1200)throw Error('SHADOW_BARRIER_NOT_REACHED');await next();}
 const c=canvas(),candidate=api.pending(c),before=api.numeric(c),tick=c.dataset.renderTick;
 if(candidate.input.snapshot.tick!==121||tick!==published)throw Error('SHADOW_BARRIER_WRONG_IDENTITY');
 if(api.prepare(c,{})!=='idle'||api.pending(c)!==candidate)throw Error('FOREIGN_OWNER_RESUMED');
 for(let i=0;i<4;i++){if(api.prepare(c,candidate.input.presentationOwner)!=='ready')throw Error('BARRIER_RESUMED');await next();}
 const retained=await window.controllerFrames.capture();if(retained!==expected)throw Error('SHADOW_PREPARATION_CHANGED_COMPOSED_PICTURE');
 if(!before?.entries)throw Error('NUMERIC_PREPARATION_NOT_EXERCISED');
 api.cancel(c);const after=api.numeric(c);if(api.pending(c)||after?.entries!==0)throw Error('CANCEL_LEFT_TRANSACTION_STATE');
 globalThis.__holdShadowBarrier=false;
 const result=await ready();await baselineCapture;
 globalThis.__shadowBarrierResult={candidateTick:candidate.input.snapshot.tick,publishedTick:tick,foreignOwnerRejected:true,repeatedBarrierChecks:4,composedEqual:true,before,after,cancelled:true};
 return result;
};`;
replace('\n  await build({entryPoints:[renderer]',`
  writeFileSync(renderer,readFileSync(renderer,'utf8')+${JSON.stringify(exercise)});
  await build({entryPoints:[renderer]`);
replace("{status:'PASS',samples,stable,before,after,lifecycle,release,responses}","{status:'PASS',samples,stable,before,after,lifecycle,release,responses,barrier:await w.webContents.executeJavaScript('globalThis.__shadowBarrierResult')}");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const generated=join(out,'capture.ts');writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
const capture=(await import(pathToFileURL(generated).href)).captureControllerViewport;
await runEngineGate('N08','engine-product-development/1','raf-shadow-barrier','ACTUAL_PREPARED_SHADOW_CANCELLATION_AND_COMPOSED_RETENTION',[
 {id:'actual-ready-candidate-owner-retained-picture-cancel-numeric-rebuild-and-zero-owned-resources',async run(){
  const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots=[];
  try{snapshots.push(host.renderSnapshot(1,0));for(let tick=1;tick<=135;tick++){assert.equal((await host.advance([[]])).failure,null);if(tick===121||tick===135)snapshots.push(host.renderSnapshot(1,tick));}}finally{await host.close();}
  const path=await capture(join(out,'actual'),f.root,snapshots,files,false,false,false,true),r=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(r.status,'PASS');assert.equal(r.barrier.candidateTick,121);assert.equal(r.barrier.publishedTick,'0');assert(r.barrier.composedEqual&&r.barrier.cancelled&&r.barrier.foreignOwnerRejected);assert.equal(r.barrier.after.entries,0);
  assert.deepEqual(r.samples.map(s=>s.tick),[0,121,135]);assert.equal(r.release.owned,0);assert.equal(r.asyncProbe.blockingWaits,0);assert.equal(r.asyncProbe.readbacksBeforeReady,0);assert.equal(r.asyncProbe.ownedSyncs,0);assert.equal(r.asyncProbe.fences,r.asyncProbe.deleted);assert.deepEqual(r.asyncProbe.errors,[]);
  return{path,barrier:r.barrier,asyncProbe:r.asyncProbe,ownedAfterClose:0};
 }}
],[import.meta.filename,source,'docs/development/contracts/N08-RAF-SHADOW-PREPARATION.json','studio/electron/renderer/webgl3d-renderer.ts','studio/electron/renderer/EngineViewport.tsx','target/debug/game-runtime.exe'],()=>readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()&&!e.parentPath.includes('user-data')).map(e=>join(e.parentPath,e.name)));
