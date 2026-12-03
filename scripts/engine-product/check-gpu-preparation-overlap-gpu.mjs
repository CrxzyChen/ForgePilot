import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("const contract='docs/development/contracts/N08-DRAW-BACKPRESSURE.json'", "const contract='docs/development/contracts/N08-GPU-PREPARATION-OVERLAP.json'");
replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'", "'gpu-preparation-overlap-gpu','ACTUAL_BOUNDED_GPU_PREPARATION_OVERLAP_PNG_IDLE_DEVICE_AND_RETIREMENT'");
replace('(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$','(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|controller-gpu-candidate\\\\.ts)$');
const tag=`if(args.path.endsWith('controller-gpu-candidate.ts')){const before='      this.sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'      (globalThis as any).__n08CreatingFence=identity;try{this.sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);}finally{delete (globalThis as any).__n08CreatingFence;}');}`;
replace("if(args.path.endsWith('EngineViewport.tsx')){",tag+"if(args.path.endsWith('EngineViewport.tsx')){");
const probeEdits=[
 ['p.fenceSync=function(...args){forceNextFence=true;return overlapFence.apply(this,args)};', 'p.fenceSync=function(...args){if(overlapRequests<=2)forceNextFence=true;return overlapFence.apply(this,args)};'],
 ["throw Error('Pending mislabeled actual frame tick');", "throw Error('Pending mislabeled actual frame tick '+JSON.stringify({previousTick,actual:canvas().dataset.renderTick,current:current.tick,main:row.main,stack:new Error().stack}));"],
 ['if(i===0||i===${snapshots.length-1})fs.writeFileSync', 'if(true)fs.writeFileSync'],
 ['const probe={fences:0,','const probe={fenceEvents:[],overlapSubmissions:0,maxOwnedSyncs:0,mainForcedPending:0,fences:0,'],
 ['probe.fences++;probe.ownedSyncs=syncs.size;', "if(probe.fenceEvents.length>=128)throw Error('FENCE_EVENTS_OVERFLOW');probe.fenceEvents.push({event:'create',identity:String(globalThis.__n08CreatingFence).slice(-45),current:current.tick,published:canvas()?.dataset.renderTick,owners:[...syncs.values()].map(r=>({main:r.main,pending:r.pendingObserved}))});probe.fences++;probe.ownedSyncs=syncs.size;"],
 ['syncs.set(sync,{remaining:forceNextFence?3:0,reads:outputReads});', "const main=String(globalThis.__n08CreatingFence??'').endsWith('/draw');if(!main&&[...syncs.values()].some(row=>row.main&&row.pendingObserved))probe.overlapSubmissions++;syncs.set(sync,{main,created:performance.now(),pendingObserved:false,remaining:main?24:forceNextFence?3:0,reads:outputReads});probe.maxOwnedSyncs=Math.max(probe.maxOwnedSyncs,syncs.size);if(probe.maxOwnedSyncs>2)throw Error('MORE_THAN_ONE_MAIN_AND_ANIMATION_CANDIDATE');"],
 ['const row=syncs.get(sync);if(row&&(row.remaining||capturePending)){', "const row=syncs.get(sync);if(row?.main&&performance.now()-row.created>4900)row.remaining=0;if(row&&(row.remaining||capturePending)){if(row.main){row.pendingObserved=true;probe.mainForcedPending++;}"],
 ["if(outputReads!==row.reads){", "if(!row.main&&outputReads!==row.reads){"],
];
const anchor='code=code.replace(/(^import';
const at=code.indexOf(anchor);assert(at>0);
code=code.slice(0,at)+probeEdits.map(([before,after])=>'replace('+JSON.stringify(before)+','+JSON.stringify(after)+');').join('\n')+'\n'+code.slice(at);
replace(' assert(game.samples.at(-1).drawBackpressureWaits>0);', ` assert(game.asyncProbe.overlapSubmissions>0,'ANIMATION_NOT_SUBMITTED_BEHIND_PENDING_MAIN');assert.equal(game.asyncProbe.maxOwnedSyncs,2);assert(game.asyncProbe.mainForcedPending>0);
 assert.deepEqual(game.samples.map(s=>s.tick),[0,135,135]);assert(game.overlapProbe.ticks.some(r=>r.tick===121));assert(game.overlapProbe.ticks.some(r=>r.tick===135));
 for(const tick of [121,135])assert.equal(game.overlapProbe.captures.find(r=>r.tick===tick)?.hash,streamBefore.overlapProbe.captures.find(r=>r.tick===tick)?.hash);
 assert.equal(streamBefore.asyncProbe.overlapSubmissions,0);assert.equal(streamBefore.asyncProbe.ownedSyncs,0);assert.deepEqual(streamBefore.asyncProbe.errors,[]);
 assert(game.samples.at(-1).drawBackpressureWaits>0);`);
replace('const f=createControllerAttachmentProjectFixture(out),host=await NativeProjectSession.open', "const f=createControllerAttachmentProjectFixture(out);const camera=f.scene.objects.find(o=>o.components.some(c=>c.type==='render:camera3d'));assert(camera);camera.components.find(c=>c.type==='core:transform3d').data.position={x:0,y:5,z:10};f.put(f.manifest.scene,f.scene);const host=await NativeProjectSession.open");
replace("['scene',undefined,true,false]", "['scene',undefined,true,false],['stream-before',resolve(contract),false,false]");
replace('device,false,false,!frozen&&!scene,false,false,frozen,false,scene)', "device,false,false,(!frozen&&!scene)||name==='stream-before',false,(!frozen&&!scene)||name==='stream-before',frozen,false,scene)");
replace('const [before,game,scene]=paths.map', 'const [before,game,scene,streamBefore]=paths.map');
replace('for(const r of [before,game,scene])', 'for(const r of [before,game,scene,streamBefore])');
replace('return{mainDrawWaits:', 'return{streamBefore:streamBefore.overlapProbe,streamAfter:game.overlapProbe,continuousPictureEqual:true,mainDrawWaits:');
replace('[import.meta.filename,source,contract,','[import.meta.filename,'+JSON.stringify(import.meta.filename)+','+JSON.stringify(source)+',source,contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gpu-preparation-overlap-gpu-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,probeEdits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
