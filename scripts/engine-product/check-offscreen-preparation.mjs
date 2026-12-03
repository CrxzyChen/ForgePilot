/** Real GPU default-buffer stability at the final offscreen preparation barrier. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/check-game-picking-demand.mjs');
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
const hook = `if(args.path.endsWith('webgl3d-renderer.ts')&&!frozen.has(args.path)){
const read="const n08DefaultPixels=()=>{const binding=gl.getParameter(gl.FRAMEBUFFER_BINDING),pixels=new Uint8Array(pixelWidth*pixelHeight*4);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.readPixels(0,0,pixelWidth,pixelHeight,gl.RGBA,gl.UNSIGNED_BYTE,pixels);gl.bindFramebuffer(gl.FRAMEBUFFER,binding);return pixels;};const n08Before=n08DefaultPixels();";
const begin='  const offscreenPreparation = Boolean(asyncIdentity && preservedContexts.get(gl));';assert.equal(contents.split(begin).length,2);contents=contents.replace(begin,begin+read);
const finish='    // Preparation may fill the private linear target, but cannot expose it.';assert.equal(contents.split(finish).length,2);contents=contents.replace(finish,"    const n08After=n08DefaultPixels();if(n08Before.length!==n08After.length||n08Before.some((v,i)=>v!==n08After[i]))throw Error('OFFSCREEN_PREPARATION_CHANGED_VISIBLE_BUFFER');(globalThis as any).__offscreenStable=((globalThis as any).__offscreenStable??0)+1;"+finish);
}`;
replace("if(args.path.endsWith('EngineViewport.tsx')){", hook + "if(args.path.endsWith('EngineViewport.tsx')){");
replace('pickingRegions:globalThis.__n08PickingRegions??-1,tick:current.tick', 'offscreenStable:globalThis.__offscreenStable??0,pickingRegions:globalThis.__n08PickingRegions??-1,tick:current.tick');
replace("'game-picking-demand','ACTUAL_ORDINARY_GAME_PIXELS_AND_INPUT_WITHOUT_EDITOR_PICKING_WORK'", "'offscreen-preparation','ACTUAL_DEFAULT_FRAMEBUFFER_STABILITY_AT_OFFSCREEN_READY_NOT_PERFORMANCE'");
replace("assert(before.samples.every(s=>s.pickingRegions>0));", "assert(game.samples.at(-1).offscreenStable>=3);assert(scene.samples.at(-1).offscreenStable>=3);assert(before.samples.every(s=>s.pickingRegions>0));");
replace("[import.meta.filename,source,contract,", "[import.meta.filename,source,contract,'docs/development/contracts/N08-OFFSCREEN-PREPARATION.json'," + JSON.stringify(source) + ',');
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, pre, _q, path) => pre + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/offscreen-preparation-method-')), generated = join(out, 'check.mjs');
writeFileSync(generated, code); writeFileSync(join(out, 'method.json'), JSON.stringify({ source, sourceSha256: hashFile(source), generated, generatedSha256: hashFile(generated), edits }, null, 2));
await import(pathToFileURL(generated).href);
