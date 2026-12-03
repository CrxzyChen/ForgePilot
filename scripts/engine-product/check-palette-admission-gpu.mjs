import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-draw-fence-idle-gpu.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("const contract='docs/development/contracts/N08-DRAW-BACKPRESSURE.json'", "const contract='docs/development/contracts/N08-PALETTE-ADMISSION.json'");
replace("'draw-fence-idle-gpu','ACTUAL_5200MS_IDLE_THEN_NEW_WHOLE_FRAME_AND_DEVICE_RETIREMENT'", "'palette-admission-gpu','ACTUAL_OWNED_PALETTE_ORDINARY_VIEWPORT_PNG_IDLE_DEVICE_AND_RETIREMENT'");
replace('drawBackpressureWaits:globalThis.__n08DrawWaits??0,', 'paletteAdmissionWork:{...globalThis.__n08PaletteAdmissions},drawBackpressureWaits:globalThis.__n08DrawWaits??0,');
const pattern='(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts)$';
replace(pattern,'(EngineViewport\\\\.tsx|webgl3d-renderer\\\\.ts|native-controller-palette\\\\.ts|selected-skin-model-resource\\\\.ts|selected-skin-output-pool\\\\.ts|webgl-animation-skinner\\\\.ts|selected-skin-palette-admission\\\\.ts)$');
const hook=`if(args.path.endsWith('selected-skin-palette-admission.ts')){
 const patches=[
  ['  const item = owned.get(palette as OwnedSelectedSkinPalette);', '  const item = owned.get(palette as OwnedSelectedSkinPalette);const work=(globalThis.__n08PaletteAdmissions??={owned:0,raw:0,validated:0,encoded:0});if(item)work.owned++;else work.raw++;'],
  ['validate(item.bytes, boneCount); item.work.validated++;','validate(item.bytes, boneCount); item.work.validated++;work.validated++;'],
  ['key = selectedPaletteByteKey(item.bytes); item.work.encoded++;','key = selectedPaletteByteKey(item.bytes); item.work.encoded++;work.encoded++;']
 ];for(const[before,after]of patches){assert.equal(contents.split(before).length,2,before);contents=contents.replace(before,after);}
}`;
replace("if(args.path.endsWith('EngineViewport.tsx')){", hook+"if(args.path.endsWith('EngineViewport.tsx')){");
replace(' assert(game.samples.at(-1).drawBackpressureWaits>0);', ` const admission=game.samples.at(-1).paletteAdmissionWork;assert(admission.owned>admission.validated&&admission.validated>0);assert.equal(admission.encoded,admission.validated);assert.equal(admission.raw,0);
 assert(game.samples.at(-1).drawBackpressureWaits>0);`);
replace(' return{mainDrawWaits:', ' return{paletteAdmissionWork:admission,mainDrawWaits:');
replace('[import.meta.filename,source,contract,', '[import.meta.filename,'+JSON.stringify(import.meta.filename)+','+JSON.stringify(source)+',source,contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/palette-admission-gpu-adapter-')),generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
