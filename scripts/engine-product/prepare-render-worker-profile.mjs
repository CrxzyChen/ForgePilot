/** Ordinary Vite build with read-only Worker context observations. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs'),contract=resolve('docs/development/contracts/N08-RENDER-WORKER-CHANNEL.json');
const control=process.argv[6]==='control';assert(!process.argv[6]||control);
const snapshots=JSON.parse(readFileSync(contract,'utf8')).sources.filter(r=>r.path==='studio/electron/renderer/EngineViewport.tsx');assert.equal(snapshots.length,1);
for(const r of snapshots)assert.equal(hashFile(r.snapshot),r.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/render-worker-profile-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
const inject=`
const appendixLine=code.split('\\n').find(line=>line.startsWith('const append = '));assert(appendixLine);
replace(appendixLine,appendixLine.slice(0,-1)+' + '+JSON.stringify(${JSON.stringify('\nimport{viewportWorkerPicture}from "./viewport-worker-observation.ts";\nObject.assign(window,{__n08ViewportWorkerPicture:()=>{const canvas=document.querySelector(".game-runtime-editor .engine-viewport-webgl");return canvas?viewportWorkerPicture(canvas):undefined;}});\n')})+';');
replace('const bindings = {};','const bindings = {};\\nbindings['+JSON.stringify(${JSON.stringify(import.meta.filename)})+']=hashFile('+JSON.stringify(${JSON.stringify(import.meta.filename)})+');\\nconst workerControlSources='+${JSON.stringify(JSON.stringify(control?snapshots:[]))}+';const workerControlUsed=[];');
replace("  const file = id.split('?')[0];", "  const file = id.split('?')[0];\\n  const frozen=workerControlSources.find(r=>resolve(r.path)===resolve(file));if(frozen){assert.equal(hashFile(frozen.snapshot),frozen.sha256);bindings[frozen.snapshot]=frozen.sha256;code=readFileSync(frozen.snapshot,'utf8');if(!workerControlUsed.some(r=>r.path===frozen.path))workerControlUsed.push(frozen);}");
replace('  if (resolve(file) === main) {','  if(frozen)return code;\\n  if (resolve(file) === main) {');
replace('const wrapper = join(out,', 'assert.equal(workerControlUsed.length,workerControlSources.length);\\nconst wrapper = join(out,');
replace('const buildEntry = join(out,', ${JSON.stringify("const workerPluginMarker='        mikktspaceBundlePlugin(),';assert.equal(generated.split(workerPluginMarker).length,2);generated=generated.replace(workerPluginMarker,workerPluginMarker+'\\n        globalThis.__n08WindowClockPlugin(),');\nconst buildEntry = join(out,")});
replace("fullOrdinaryBuild: true, qualification:", "fullOrdinaryBuild: true, workerRenderer:${!control}, workerControlSources:workerControlUsed, qualification:");
replace("identity: 'n08-studio-engine-profile-prepared/1', profile", "identity: 'n08-studio-engine-profile-prepared/1', profile:{...profile,rendererBackend:'${control?'direct':'worker'}'}");
`;
const before="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(before).length,2);code=code.replace(before,inject+'\n'+before);edits.push({before,after:inject+'\n'+before});
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,control,edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
