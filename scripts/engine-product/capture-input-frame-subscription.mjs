import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const gatePath = resolve('artifacts/engine-functional/N08/input-game-picking/run-ufb1Je/result.json');
const gate = JSON.parse(readFileSync(gatePath, 'utf8'));
const source = Object.keys(gate.hashes).find(p => p.includes('input-game-picking-adapter-') && p.endsWith('capture.mjs'));
assert(source); assert.equal(hashFile(source), gate.hashes[source]);
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'", "'input-frame-subscription','ORDINARY_COMPOSED_FRAME_EVENT_OBSERVER_NOT_PHYSICAL_QUALIFICATION'");
replace('to Electron capturePage composed PNG receipt/decode', 'to Electron presentation-event composed PNG receipt/decode');
replace("    mainCdp.close();mainCdp=undefined;", "    state.frameObserver=(await mainCdp.call('Runtime.evaluate',{expression:'globalThis.__n08FrameObserverReport()',returnByValue:true})).result.value;assert(state.frameObserver.active&&!state.frameObserver.pending&&state.frameObserver.callbacks>=state.inputs.length);mainCdp.close();mainCdp=undefined;");
replace('[process.argv[1],import.meta.filename,', '[process.argv[1],import.meta.filename,' + [import.meta.filename, source, gatePath, resolve('docs/development/contracts/N08-INPUT-FRAME-SUBSCRIPTION.json')].map(p => JSON.stringify(p)).join(',') + ',');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/input-frame-subscription-adapter-')), generated = join(out, 'capture.mjs');
writeFileSync(generated, code); writeFileSync(join(out, 'derivation.json'), JSON.stringify({ source, sourceSha256: hashFile(source), edits, generated, generatedSha256: hashFile(generated) }, null, 2));
await import(pathToFileURL(generated).href);
