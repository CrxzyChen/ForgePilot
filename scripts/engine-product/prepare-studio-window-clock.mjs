/** Build current ordinary Studio in artifacts, with bounded opt-in observations. */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAudio2PublicFixture } from '../engine/audio2-public-fixture.ts';
import { hashFile } from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const [runtimePath, playerPath, launcherPath] = process.argv.slice(2).map(p => resolve(p));
assert(runtimePath && playerPath && launcherPath);
const runtime = read(runtimePath), player = read(playerPath), launcher = read(launcherPath);
assert.equal(runtime.identity, 'n08-studio-commit-clock-build/1');
assert(['n08-targeted-player-build/1', 'n08-commit-endpoint-player-build/1'].includes(player.identity));
const bindings = {};
for (const [p, r] of [[runtimePath, runtime], [playerPath, player]]) {
  assert.equal(r.status, 'PASS'); assert.deepEqual(r.changedInputs, []); bindings[p] = hashFile(p);
  Object.assign(bindings, r.hashes, r.binaries);
  for (const run of r.runs) { assert.equal(run.status, 'PASS'); bindings[run.log] = run.logHash; }
}
assert.equal(launcher.status, 'BUILT_NOT_QUALIFIED'); Object.assign(bindings, launcher.hashes);
bindings[launcherPath] = hashFile(launcherPath); bindings[launcher.executable] = launcher.binarySha256;
for (const [p, h] of Object.entries(bindings)) assert.equal(hashFile(p), h, p);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-window-clock-prepared-'));
const app = join(out, 'app'); mkdirSync(app);
for (const name of ['templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(app, name), 'junction');
const binaryRoot = join(app, 'target/debug'); mkdirSync(binaryRoot, { recursive: true });
const binaries = {};
for (const [p, h] of Object.entries({ ...runtime.binaries, ...player.binaries, [resolve('target/debug/kernelctl.exe')]: hashFile('target/debug/kernelctl.exe') })) {
  const target = join(binaryRoot, p.split(/[\\/]/u).at(-1)); copyFileSync(p, target); assert.equal(hashFile(target), h); binaries[target] = h; bindings[p] = h;
}
copyFileSync('package.json', join(app, 'package.json')); bindings[resolve('package.json')] = hashFile('package.json');
const fixture = createAudio2PublicFixture(join(out, 'fixture'), 'mixed');
assert.equal(fixture.document.nodes.filter(n => n.parent === 'list').length, 200); assert.equal(fixture.audio.voices.length, 32);
const budgetPath = resolve('docs/design/R16-MEASUREMENT-CONTRACT.json'), budgets = read(budgetPath);
for (const resource of budgets.fixture.resources) assert.equal(hashFile(join(fixture.root, resource.projectPath)), resource.sourceHash);
const inputs = new Set([import.meta.filename, 'scripts/build-electron.mjs', 'scripts/mikktspace-bundle-plugin.mjs', 'scripts/copy-installed-authoring-fixtures.mjs',
  'scripts/engine/audio2-public-fixture.ts', 'scripts/engine/ui-audio-target-fixture.ts', 'scripts/engine/ui-audio-fixture.ts', 'package-lock.json', budgetPath,
  'docs/development/contracts/N08-STUDIO-WINDOW-CLOCK.json', 'docs/development/contracts/N08-STUDIO-WINDOW-SURFACES.json']);
const main = resolve('studio/electron/main.ts'), renderer = resolve('studio/electron/renderer/main.tsx');
const before = '  workspace = new StudioCommandRegistry({\n    projectRoot,';
const after = '  workspace = new StudioCommandRegistry({\n    nativeCommitCollection: {version:"studio-commit-collection/1", retired(report) { (globalThis as unknown as {__n08CommitFinal:(value:unknown)=>void}).__n08CommitFinal(report); }},\n    projectRoot,';
const append = '\nimport {observeViewportDraws} from "./viewport-draw-observation.ts";\nObject.assign(window,{__n08BeginDraws:()=>{const canvas=document.querySelector<HTMLCanvasElement>(".game-runtime-editor .engine-viewport-webgl");if(!canvas)throw Error("NO_GAME_CANVAS");const observer=observeViewportDraws(canvas,1320);Object.assign(window,{__n08Draws:observer});return true;}});\n';
const edits = [];
for (const p of inputs) bindings[resolve(p)] = hashFile(p);
globalThis.__n08WindowClockPlugin = () => ({ name: 'n08-trusted-window-clock', enforce: 'pre', transform(code, id) {
  const file = id.split('?')[0];
  if (!file.includes('\0') && existsSync(file)) {
    const path = resolve(file), hash = hashFile(path); inputs.add(path);
    if (bindings[path]) assert.equal(hash, bindings[path], path); else bindings[path] = hash;
  }
  if (resolve(file) === main) { const normalized = code.replaceAll('\r\n', '\n'); assert.equal(normalized.split(before).length, 2); edits.push({ path: main, before, after }); return normalized.replace(before, after); }
  if (resolve(file) === renderer) { edits.push({ path: renderer, append }); return code + append; }
} });
const buildSource = readFileSync('scripts/build-electron.mjs', 'utf8');
let generated = buildSource;
for (const dependency of ['./mikktspace-bundle-plugin.mjs', './copy-installed-authoring-fixtures.mjs']) {
  assert.equal(generated.split("from '" + dependency + "'").length, 2);
  generated = generated.replace("from '" + dependency + "'", 'from ' + JSON.stringify(pathToFileURL(resolve('scripts', dependency)).href));
}
const marker = 'plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])]'; assert.equal(generated.split(marker).length, 2);
generated = generated.replace(marker, 'plugins: [mikktspaceBundlePlugin(), globalThis.__n08WindowClockPlugin(), ...(options.plugins ?? [])]');
const buildEntry = join(out, 'build.mjs'); writeFileSync(buildEntry, generated); inputs.add(buildEntry);
const previousOutput = process.env.AIGAME_STUDIO_BUILD_OUTPUT; process.env.AIGAME_STUDIO_BUILD_OUTPUT = join(app, 'dist/electron');
try { await import(pathToFileURL(buildEntry).href); }
finally { if (previousOutput === undefined) delete process.env.AIGAME_STUDIO_BUILD_OUTPUT; else process.env.AIGAME_STUDIO_BUILD_OUTPUT = previousOutput; delete globalThis.__n08WindowClockPlugin; }
assert.equal(edits.filter(e => e.path === main).length, 1); assert.equal(edits.filter(e => e.path === renderer).length, 1);
const wrapper = join(out, 'main.mjs');
writeFileSync(wrapper, `import {app,screen} from 'electron';import {writeFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';
const out=process.env.N08_WINDOW_OUTPUT;let finalCount=0;
globalThis.__n08CommitFinal=report=>{finalCount++;writeFileSync(out+'/ledger.json',JSON.stringify({finalCount,report:report??null}));};
writeFileSync(out+'/startup.json',JSON.stringify({pid:process.pid,parent:process.ppid,bootstrapPid:process.env.AIGAME_STUDIO_BOOTSTRAP_PID,flags:app.commandLine.getSwitchValue('js-flags'),versions:process.versions}));
app.on('browser-window-created',(_event,w)=>{w.once('ready-to-show',()=>{const d=screen.getAllDisplays().find(d=>d.scaleFactor===1&&d.workArea.width>=2020&&d.workArea.height>=1220);if(!d){writeFileSync(out+'/geometry.json',JSON.stringify({status:'UNAVAILABLE_DISPLAY',displays:screen.getAllDisplays()}));app.quit();return;}w.setPosition(d.workArea.x+10,d.workArea.y+10);w.setContentSize(2000,1200);w.showInactive();writeFileSync(out+'/geometry.json',JSON.stringify({status:'MEASURED',scaleFactor:d.scaleFactor,content:w.getContentBounds(),display:d,displays:screen.getAllDisplays()}));});});
await import(pathToFileURL(${JSON.stringify(join(app, 'dist/electron/main/main.js'))}).href);
`);
const files = directory => readdirSync(directory, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
for (const p of inputs) {
  if (existsSync(p)) { const path = resolve(p); if (bindings[path]) assert.equal(hashFile(path), bindings[path], path); else bindings[path] = hashFile(path); }
}
for (const [p, h] of Object.entries({ ...runtime.hashes, ...player.hashes, ...launcher.hashes })) assert.equal(hashFile(p), h, p);
const method = join(out, 'method.json'); writeFileSync(method, JSON.stringify({ identity: 'n08-studio-window-clock-build-method/1', edits, originalBuild: 'scripts/build-electron.mjs', originalSha256: hashFile('scripts/build-electron.mjs'), generatedSha256: hashFile(buildEntry), fullOrdinaryBuild: true, qualification: 'NOT_RUN' }, null, 2));
const electron = resolve('node_modules/electron/dist/electron.exe'); bindings[electron] = hashFile(electron);
const artifacts = [...files(join(app, 'dist/electron')), ...Object.keys(binaries), wrapper, method, join(app, 'package.json')];
const prepared = { identity: 'n08-studio-window-clock-prepared/1', status: 'PREPARED_NOT_RUN', app, project: fixture.root, entry: wrapper,
  electron, bootstrap: launcher.executable, runtime: { path: join(binaryRoot, 'game-runtime.exe'), sha256: binaries[join(binaryRoot, 'game-runtime.exe')] },
  sourceHashes: bindings, artifactHashes: Object.fromEntries(artifacts.map(p => [p, hashFile(p)])), projectHashes: Object.fromEntries(fixture.files.filter(p => !p.replaceAll('\\', '/').includes('/.aigame/local/')).map(p => [p, hashFile(p)])),
  referenceId: budgets.reference.id, qualification: 'NOT_RUN', installed: false, activeClientReplaced: false };
writeFileSync(join(out, 'prepared.json'), JSON.stringify(prepared, null, 2)); console.log(JSON.stringify({ prepared: join(out, 'prepared.json') }));
