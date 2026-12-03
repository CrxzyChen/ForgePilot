/** Exact complete viewport comparison for private palette upload reuse. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("const contract='docs/development/contracts/N08-DRAW-BACKPRESSURE.json'","const contract='docs/development/contracts/N08-OWNED-PALETTE-UPLOAD.json'");
replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'","'owned-palette-upload-window','ACTUAL_OWNED_PALETTE_GAME_SCENE_PIXELS_IDLE_DEVICE_LIFETIME'");
replace('(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$','(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|selected-skin-output-pool\\\\.ts|selected-skin-palette-admission\\\\.ts|webgl-animation-skinner\\\\.ts)$');
replace(" assert(game.samples.at(-1).drawBackpressureWaits>0);"," assert(game.samples.every(s=>s.selected.gpu.certificateSubmissions>0&&s.selected.gpu.certifiedOutputs>0));assert(before.samples.every(s=>s.selected.gpu.certificateSubmissions>0&&s.selected.gpu.certifiedOutputs>0));assert(game.samples.at(-1).drawBackpressureWaits>0);");
replace('[import.meta.filename,source,contract,','[import.meta.filename,'+JSON.stringify(import.meta.filename)+',source,contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/owned-palette-upload-window-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
