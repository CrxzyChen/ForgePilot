import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("N08-DRAW-BACKPRESSURE.json","N08-BOUNDED-DRAW-QUEUE.json");
replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'","'bounded-draw-window','TWO_MAIN_FRAMES_ACTUAL_PIXELS_INPUT_IDLE_DEVICE_RETIREMENT'");
replace("if(previous.fence.poll(previous.fence.identity).status==='pending')return false;","if(result.status==='pending')return queue.length<2;");
replace("if(previous.fence.poll(previous.fence.identity).status==='pending'){globalThis.__n08DrawWaits=(globalThis.__n08DrawWaits??0)+1;return false;}","if(result.status==='pending'){if(queue.length>=2)globalThis.__n08DrawWaits=(globalThis.__n08DrawWaits??0)+1;return queue.length<2;}");
replace('(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$','(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|controller-gpu-candidate\\\\.ts)$');
const tag=`if(args.path.endsWith('controller-gpu-candidate.ts')){const before='      this.sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);';assert.equal(contents.split(before).length,2);contents=contents.replace(before,'      (globalThis as any).__n08CreatingFence=identity;try{this.sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);}finally{delete (globalThis as any).__n08CreatingFence;}');}`;
replace("if(args.path.endsWith('EngineViewport.tsx')){",tag+"if(args.path.endsWith('EngineViewport.tsx')){");
const probeEdits=[
 ['const probe={fences:0,','const probe={maxMain:0,maxAnimation:0,mainForcedPending:0,fences:0,'],
 ['syncs.set(sync,{remaining:forceNextFence?3:0,reads:outputReads});',"const main=String(globalThis.__n08CreatingFence??'').endsWith('/draw');syncs.set(sync,{main,created:performance.now(),remaining:main?24:forceNextFence?3:0,reads:outputReads});const mainCount=[...syncs.values()].filter(r=>r.main).length;probe.maxMain=Math.max(probe.maxMain,mainCount);probe.maxAnimation=Math.max(probe.maxAnimation,syncs.size-mainCount);if(probe.maxMain>2||probe.maxAnimation>1)throw Error('DRAW_QUEUE_CAPACITY_EXCEEDED');"],
 ['const row=syncs.get(sync);if(row&&(row.remaining||capturePending)){',"const row=syncs.get(sync);if(row?.main){if(performance.now()-row.created>4900)row.remaining=0;if(row.remaining){row.remaining--;probe.mainForcedPending++;return this.TIMEOUT_EXPIRED;}return waitFence.call(this,sync,flags,timeout);}if(row&&(row.remaining||capturePending)){"],
];
const anchor='code=code.replace(/(^import',at=code.indexOf(anchor);assert(at>0);code=code.slice(0,at)+probeEdits.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+code.slice(at);
replace(' assert(game.samples.at(-1).drawBackpressureWaits>0);'," assert.equal(game.asyncProbe.maxMain,2);assert.equal(game.asyncProbe.maxAnimation,1);assert(game.asyncProbe.mainForcedPending>0);assert(game.samples.at(-1).drawBackpressureWaits>0);");
replace('[import.meta.filename,source,contract,','[import.meta.filename,'+JSON.stringify(import.meta.filename)+',source,contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounded-draw-window-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,probeEdits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
