/** Reuse the full frame/idle/device checks with one exact frozen pool reference. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-DRAW-BACKPRESSURE.json','N08-PRIMITIVE-STABLE-REUSE.json');
replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'","'primitive-stable-window','ACTUAL_MAIN_SHADOW_PNG_IDLE_DEVICE_AND_RETIREMENT'");
replace('(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$','(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|studio-primitive-instance-pool\\\\.ts)$');
replace('[import.meta.filename,source,contract,','[import.meta.filename,'+JSON.stringify(import.meta.filename)+',source,contract,');
replace('const plugin=', 'replace("if(i===0||i===${snapshots.length-1})fs.writeFileSync","fs.writeFileSync");\nconst plugin=');
replace('for(const index of [0,2])','for(const index of [0,1,2])');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/primitive-stable-window-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
