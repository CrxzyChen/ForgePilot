import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { hashFile } from '../engine/evidence.ts';
import { boundLifecycleObserver } from '../engine/bounded-lifecycle-observer.ts';

const candidatePath = resolve(process.argv[2]), out = resolve(process.argv[3]);
const diagnostic = process.argv.includes('--diagnostic-three');
const candidate = JSON.parse(readFileSync(candidatePath, 'utf8'));
assert.equal(candidate.identity, 'engine-studio-memory-candidate/1');
assert.equal(candidate.status, 'PREPARED_NOT_RUN');
for (const [p, h] of Object.entries({ ...candidate.sources, ...candidate.binaries, ...candidate.fixture })) assert.equal(hashFile(p), h, p);
mkdirSync(out, { recursive: true });
const root = join(out, 'project'); cpSync(candidate.root, root, { recursive: true, errorOnExist: true, force: false });
const original = readFileSync(candidate.entry, 'utf8'), bounded = boundLifecycleObserver(original);
let source = bounded.source; const edits = [...bounded.edits];
function change(before, after) {
  assert.equal(source.split(before).length, 2, before); source = source.replace(before, () => after); edits.push({ before, after });
}
const client = resolve('scripts/engine-product/studio-observer-isolate-client.mjs');
const host = resolve('scripts/engine-product/studio-observer-isolate-main.mjs');
change("import {app,nativeImage,ipcMain} from 'electron';", `import {createObserver} from ${JSON.stringify(pathToFileURL(client).href)};const observer=await createObserver();const {app,win,nativeImage,js,resourceCount,mainMemory,consoleErrors}=observer;`);
change(source.split('\n').find(line => line.startsWith('const out=')),
  'const out=' + JSON.stringify(out) + ',root=' + JSON.stringify(root) + ',appRoot=' + JSON.stringify(candidate.appRoot) + ';');
change("app.commandLine.appendSwitch('force-device-scale-factor',\"1\");", '/* Startup scale is set by the main observer host. */');
change('let win,started=false;', 'let started=false;');
change('const cases=[],errors=[],consoleErrors=[],cycles=', 'const cases=[],errors=[],cycles=');
change(source.split('\n').find(line => line.startsWith('let resourceRequests=0;')), '/* Audio resource reads are counted by the main observer host. */');
change('const js=code=>win.webContents.executeJavaScript(code);', '/* Sequential renderer evaluation is owned by the observer client. */');
function changeEach(before, after, expected) {
  assert.equal(source.split(before).length - 1, expected, before);
  const prior = source; source = source.replaceAll(before, after);
  edits.push({ before: prior, after: source, kind: 'exact-whole-source-replacement', reason: before });
}
changeEach('app.getAppMetrics()', '(await app.getAppMetrics())', 3);
changeEach('process.memoryUsage()', '(await mainMemory())', 2);
changeEach('win.webContents.getZoomFactor()', '(await win.webContents.getZoomFactor())', 4);
changeEach('win.webContents.sendInputEvent(', 'await win.webContents.sendInputEvent(', 2);
change('win.webContents.setZoomFactor(d);', 'await win.webContents.setZoomFactor(d);');
change('win.setContentSize(Math.round(2000*d),Math.round(1600*d));', 'await win.setContentSize(Math.round(2000*d),Math.round(1600*d));');
change('audioReady.resourceRequests=resourceRequests;', 'audioReady.resourceRequests=await resourceCount();');
change('nativeImage.createFromBuffer(cdp).toBitmap()', 'await nativeImage.createFromBuffer(cdp).toBitmap()');
change('nativeImage.createFromBuffer(electron).toBitmap()', 'await nativeImage.createFromBuffer(electron).toBitmap()');
change('win?.destroy();app.exit(failure?1:0);', 'await app.finish(failure?1:0);');
const tail = source.slice(source.lastIndexOf("\napp.on('browser-window-created'"));
assert(tail.includes("await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);"));
change(tail, '\nawait probe();\n');
change('async function probe(){if(started)return;started=true;let failure;try{',
  "async function probe(){if(started)return;started=true;let failure;try{write('transport-preflight',await observer.preflight());");
if (diagnostic) {
  change('for(let cycle=0;cycle<39;cycle++){', 'for(let cycle=0;cycle<3;cycle++){');
  change('total:39,ticks:', 'total:3,ticks:');
}
function calls(text) {
  const file = ts.createSourceFile('probe.mjs', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), values = [];
  function visit(node) {
    if (ts.isCallExpression(node) && /^assert(?:\.|$)/u.test(node.expression.getText(file))) values.push(node.getText(file).replaceAll('await ', ''));
    ts.forEachChild(node, visit);
  }
  visit(file); return values;
}
assert.deepEqual(calls(source), calls(original), 'Every original assertion survives async Electron proxies');
let reverse = source;
for (const edit of [...edits].reverse()) {
  assert.equal(reverse.split(edit.after).length, 2, edit.reason ?? edit.before);
  reverse = reverse.replace(edit.after, () => edit.before);
}
assert.equal(reverse, original);
const workerEntry = join(out, 'worker.mjs'), entry = join(out, 'probe.mjs'), jobPath = join(out, 'job.json');
writeFileSync(workerEntry, source, { flag: 'wx' });
writeFileSync(jobPath, JSON.stringify({ identity: 'studio-observer-isolate/1', out, root, appRoot: candidate.appRoot,
  workerEntry, observerHandshake: !diagnostic }, null, 2), { flag: 'wx' });
writeFileSync(entry, 'process.argv[2]=' + JSON.stringify(jobPath) + ';await import(' + JSON.stringify(pathToFileURL(host).href) + ');\n', { flag: 'wx' });
const hashes = Object.fromEntries([process.argv[1], candidatePath, candidate.entry, client, host, workerEntry, entry, jobPath,
  'scripts/engine/bounded-lifecycle-observer.ts', 'docs/development/contracts/N08-STUDIO-OBSERVER-ISOLATE.md'].map(p => [resolve(p), hashFile(p)]));
const methodPath = join(out, 'specialization.json');
writeFileSync(methodPath, JSON.stringify({ identity: 'studio-observer-isolate-specialization/1', candidate: candidatePath,
  original: candidate.entry, originalSha256: hashFile(candidate.entry), edits,
  originalAssertions: calls(original).length, assertionsPreservedAfterAwaitNormalization: true,
  cycles: diagnostic ? 3 : 39, qualification: 'NOT_RUN', workerMemoryIncludedInRoot: true, hashes,
  productSources: candidate.sources, binaries: candidate.binaries, entry, root, appRoot: candidate.appRoot,
  electron: candidate.electron, node: candidate.node }, null, 2), { flag: 'wx' });
console.log(JSON.stringify({ method: methodPath, entry, cycles: diagnostic ? 3 : 39 }));
