/** Specialize the existing full ordinary build for a preserved engine-profile source. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const source = resolve('scripts/engine-product/prepare-studio-window-clock.mjs');
const contract = resolve('docs/development/contracts/N08-ENGINE-PROFILE-WINDOW.json');
const preset = process.argv[5] ?? 'mixed'; assert(['mixed', '3d', '2d'].includes(preset));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/engine-profile-adapter-'));
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
replace('const [runtimePath, playerPath, launcherPath] = process.argv.slice(2).map(p => resolve(p));',
  'const [runtimePath, playerPath, launcherPath] = process.argv.slice(2,5).map(p => resolve(p));');
replace("const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-window-clock-prepared-'));",
  "const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-'));");
const fixtureStart = code.indexOf('const fixture = createAudio2PublicFixture('), fixtureEnd = code.indexOf('const inputs = new Set(', fixtureStart);
assert(fixtureStart > 0 && fixtureEnd > fixtureStart);
replace(code.slice(fixtureStart, fixtureEnd), `const contractPath=${JSON.stringify(contract)}, profileContract=read(contractPath);
const origin=resolve(profileContract.source.path);assert.equal(hashFile(origin),profileContract.source.sha256);
const selected=read(origin).find(r=>r.id===${JSON.stringify(preset)});assert(selected);
const root=join(out,'fixture',selected.id),fixture={root,files:[]};
for(const[name,h]of Object.entries(selected.completedSource)){assert(!name.includes('..')&&!/^[A-Za-z]:/.test(name));const from=join(selected.root,name),to=join(root,name);assert.equal(hashFile(from),h,from);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);assert.equal(hashFile(to),h);fixture.files.push(to);bindings[from]=h;}
const installed=read(join(root,'scripts/runtime.json'));assert.equal(installed.version,'game-project/10');assert.equal(hashFile(join(root,'scripts/game-sdk.d.ts')),hashFile('sdk/game-sdk/game-sdk.d.ts'));
const scene=read(join(root,installed.scene));const objects=scene.objects.length;
assert.equal(objects,${JSON.stringify({mixed:1198,'3d':1196,'2d':1191}[preset])});
const profile={identity:'neutral-engine-profile-v1',preset:selected.id,seed:1801,objects,source:origin,sourceSha256:hashFile(origin),installedManifest:installed.version,sdkSha256:hashFile(join(root,'scripts/game-sdk.d.ts')),warmup:600,measured:3600,total:4200};
bindings[origin]=hashFile(origin);bindings[contractPath]=hashFile(contractPath);bindings[${JSON.stringify(import.meta.filename)}]=hashFile(${JSON.stringify(import.meta.filename)});bindings[${JSON.stringify(source)}]=hashFile(${JSON.stringify(source)});bindings[resolve('sdk/game-sdk/game-sdk.d.ts')]=profile.sdkSha256;
const budgetPath=resolve('docs/design/R16-MEASUREMENT-CONTRACT.json'),budgets=read(budgetPath);
`);
replace("import { resolve, join } from 'node:path';", "import { resolve, join, dirname } from 'node:path';");
replace('observeViewportDraws(canvas,1320)', 'observeViewportDraws(canvas,4200,{width:1280,height:720,devicePixelRatio:1})');
replace('  if (resolve(file) === main) {', `  if(resolve(file)===resolve('studio/electron/renderer/workbench-runtime-store.ts')){const before='      current = next;',after='      current = next;\\n      if(inputCommitted)(globalThis as any).__n08FenceTrace?.event(9,0,next.tick,next.nativeInput?.applied??0);\\n      (window as unknown as {__n08Tick:number}).__n08Tick=next.tick;\\n      (window as unknown as {__n08RuntimeStatus:string}).__n08RuntimeStatus=next.status;';assert.equal(code.split(before).length,2);edits.push({path:resolve(file),before,after});return code.replace(before,after);}
  if (resolve(file) === main) {`);
replace("bindings[origin]=hashFile(origin);", "bindings[resolve('docs/development/contracts/N08-ENGINE-PROFILE-SCALAR-OBSERVER.json')]=hashFile('docs/development/contracts/N08-ENGINE-PROFILE-SCALAR-OBSERVER.json');profile.progressObserver='existing-runtime-store-scalars';bindings[origin]=hashFile(origin);");
replace("identity: 'n08-studio-window-clock-prepared/1'", "identity: 'n08-studio-engine-profile-prepared/1', profile");
code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, prefix, _q, path) => prefix + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const generated = join(out, 'prepare.mjs'); writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({ source, sha256: hashFile(source), contract, contractSha256: hashFile(contract), edits, generated, generatedSha256: hashFile(generated), scope: 'Full current ordinary bundles, workload preserved; no historical task dependencies.' }, null, 2));
await import(pathToFileURL(generated).href);
