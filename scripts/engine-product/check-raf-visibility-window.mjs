/** Preserve the original GPU/window checks with the exact pre-trial skinner. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-DRAW-BACKPRESSURE.json','N08-RAF-VISIBILITY-PREPARATION.json');
replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'","'raf-visibility-window','ACTUAL_VISIBILITY_PREPARATION_PNG_IDLE_DEVICE_AND_RETIREMENT'");
replace('(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$','(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|webgl-animation-skinner\\\\.ts)$');
replace('[import.meta.filename,source,contract,','[import.meta.filename,'+JSON.stringify(import.meta.filename)+',source,contract,');
// Every displayed snapshot is compared, including the intermediate continuous tick.
replace('const plugin=', 'replace("if(i===0||i===${snapshots.length-1})fs.writeFileSync","fs.writeFileSync");\nconst plugin=');
replace('for(const index of [0,2])','for(const index of [0,1,2])');
replace(' assert(game.samples.at(-1).drawBackpressureWaits>0);',' assert(game.samples.every(s=>s.selected.gpu.copiedOutputBytes===0&&s.selected.gpu.directOutputBytes>0));assert.deepEqual(game.samples.map(s=>[s.selected.gpu.instancedSubmissions,s.selected.gpu.instancedOutputs]),before.samples.map(s=>[s.selected.gpu.instancedSubmissions,s.selected.gpu.instancedOutputs]));assert.equal(game.samples[0].selected.gpu.instancedSubmissions,4);assert(game.samples.every(s=>s.selected.gpu.instancedOutputs>=128));assert(game.samples.at(-1).drawBackpressureWaits>0);');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/raf-visibility-window-check-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),observer:import.meta.filename,observerSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
