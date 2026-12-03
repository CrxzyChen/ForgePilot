/** Enable bounded native diagnostics only in the isolated current window. */
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source = resolve('scripts/engine-product/prepare-studio-compound-timeline.mjs');
const contract = resolve('docs/development/contracts/N08-NATIVE-COMPOUND-COST.json');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/native-compound-cost-adapter-'));
let code = readFileSync(source, 'utf8');
function replace(before, after) {assert.equal(code.split(before).length, 2, before); code = code.replace(before, after);}
const nativeEdits = [
  ['        const child = spawn(this.#executable, [], {', "        const child = spawn(this.#executable, ['--trace-compound-cost'], {"],
  ["          child[stream].on('data', (chunk: Buffer) => {", "          child[stream].on('data', (chunk: Buffer) => {if(stream==='stderr')(globalThis as unknown as {__n08NativeCostChunk:(chunk:Buffer)=>void}).__n08NativeCostChunk(chunk);"],
];
replace('const kinds = ', `main.edits.push(...${JSON.stringify(nativeEdits)});\nconst kinds = `);
const init = "let n08NativeCostBytes=0,n08NativeCostText='';globalThis.__n08NativeCostChunk=chunk=>{n08NativeCostBytes+=chunk.byteLength;if(n08NativeCostBytes>65536)throw Error('N08_NATIVE_COST_STDERR_LIMIT');n08NativeCostText+=chunk.toString('utf8');};";
const dump = "finalCount++;clearInterval(n08Pulse);writeFileSync(out+'/native-compound-cost.jsonl',n08NativeCostText);writeFileSync(out+'/native-compound-cost-receipt.json',JSON.stringify({version:'native-compound-cost-collection/1',bytes:n08NativeCostBytes,maxBytes:65536,maxRecords:128}));";
const marker = "const marker = 'const extra=`';";
replace(marker, `replace('const extra=\u0060',${JSON.stringify('init+=' + JSON.stringify(init) + ';\nconst extra=`')});\nreplace('finalCount++;clearInterval(n08Pulse);',${JSON.stringify(dump)});\nreplace("profile.scheduleTimeline='fixed4096scalar-ring';","profile.scheduleTimeline='fixed4096scalar-ring';profile.nativeCompoundCost='bounded64-handler-frame';");\n` + marker);
replace('[workerSource, contract, import.meta.filename]', '[workerSource, contract, import.meta.filename,' + [contract, import.meta.filename].map(path => JSON.stringify(path.replaceAll('\\', '/'))).join(',') + ']');
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, prefix, _q, path) => prefix + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const generated = join(out, 'prepare.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({source, sourceSha256: hashFile(source), contract, contractSha256: hashFile(contract), generated, generatedSha256: hashFile(generated), nativeEdits, init, dump}, null, 2));
await import(pathToFileURL(generated).href);
