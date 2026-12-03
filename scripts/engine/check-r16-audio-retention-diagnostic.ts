import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const source = process.argv[2]; assert(source, 'Pass completed PCM copy control receipt');
const receipt = JSON.parse(readFileSync(source, 'utf8'));
assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);
for (const [path, hash] of Object.entries({ ...receipt.hashes, ...receipt.artifactHashes })) assert.equal(hashFile(path), hash, path);
const prior = receipt.cases[0].details.receipt.replace(/[\\/]result.json$/, '');
const bundle = resolve(prior, '../baseline.js');
const contract = 'docs/testing/R16-AUDIO-RETENTION-DIAGNOSTIC.json';
const base = resolve('artifacts/engine-functional/r16-audio-retention-diagnostic'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const html = join(out, 'index.html'), main = join(out, 'main.mjs');
writeFileSync(html, `<html><body><script type="module" src="${pathToFileURL(bundle).href}"></script></body></html>`);
let code = readFileSync(join(prior, 'main.mjs'), 'utf8');
function change(before: string, after: string) {
  assert.equal(code.split(before).length, 2, before); code = code.replace(before, () => after);
}
change(JSON.stringify(prior), JSON.stringify(out));
change(JSON.stringify(join(prior, 'index.html')), JSON.stringify(html));
change("import {writeFileSync} from 'node:fs';", "import {writeFileSync,appendFileSync} from 'node:fs';");
change("assert.equal(await win.webContents.executeJavaScript('typeof window.decoderCycle", `
win.webContents.debugger.attach('1.3');
const command=(name,params={})=>win.webContents.debugger.sendCommand(name,params);
const audioCounts={createdContexts:0,destroyedContexts:0,createdNodes:0,destroyedNodes:0},contextStates=new Map();
win.webContents.debugger.on('message',(_event,method,params)=>{
 if(!method.startsWith('WebAudio.'))return;
 appendFileSync(out+'/web-audio-events.jsonl',JSON.stringify({method,params})+'\\n');
 if(method==='WebAudio.contextCreated'){audioCounts.createdContexts++;contextStates.set(params.context.contextId,params.context.contextState);}
 if(method==='WebAudio.contextChanged')contextStates.set(params.context.contextId,params.context.contextState);
 if(method==='WebAudio.contextWillBeDestroyed'){audioCounts.destroyedContexts++;contextStates.delete(params.contextId);}
 if(method==='WebAudio.audioNodeCreated')audioCounts.createdNodes++;
 if(method==='WebAudio.audioNodeWillBeDestroyed')audioCounts.destroyedNodes++;
});
await command('WebAudio.enable');
assert.equal(await win.webContents.executeJavaScript('typeof window.decoderCycle`);
change('cycle<30', 'cycle<120');
change('const row={cycle,frame,renderer:', `const heap=await command('Runtime.getHeapUsage');
const row={cycle,frame,heap,audio:{...audioCounts,remainingContexts:contextStates.size,states:[...contextStates.values()].reduce((n,s)=>(n[s]=(n[s]??0)+1,n),{})},renderer:`);
writeFileSync(main, code);
const electron = createRequire(import.meta.url)('electron') as string;
const files = [html, main, bundle];
await runEngineGate('R16', 'r16-game-ui-audio/1', 'audio-retention-diagnostic', 'INSTRUMENTED_AUDIO_ATTRIBUTION_NOT_QUALIFICATION', [{ id: 'unchanged-product-120-cycle-all-boundary-attribution', async run() {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = ''; child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr = (stderr + value).slice(-65536); });
  const timer = setTimeout(() => child.kill(), 120000);
  const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
  writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }));
  for (const name of readdirSync(out)) if (/\.(json|jsonl)$/.test(name)) files.push(join(out, name));
  assert.equal(exit, 0, stderr);
  const records = reconstructLifecycleRecords(out); files.push(join(out, 'cycles.json'), join(out, 'process-observations.json'));
  assert.equal(records.cycles, 120); assert.equal(records.observations, 121);
  const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'));
  assert.equal(result.status, 'PASS'); assert.equal(result.semantics.cycles, 120);
  assert.equal(result.semantics.starts, 3840); assert.equal(result.semantics.stops, 3840);
  assert.equal(result.semantics.contexts, 4); assert.equal(result.semantics.cache.residentBytes, 1536000);
  for (const row of result.cycles) {
    assert.equal(typeof row.heap.usedSize, 'number'); assert.equal(typeof row.heap.totalSize, 'number');
    assert.equal(row.audio.createdContexts, row.cycle + 5);
    assert.equal(row.audio.states.running ?? 0, 0);
  }
  return { receipt: join(out, 'result.json'), records, qualification: 'NOT_RUN' };
} }], [source, contract, 'scripts/engine/check-r16-audio-retention-diagnostic.ts', 'scripts/engine/evidence.ts', 'scripts/engine/lifecycle-record-writes.ts', 'scripts/engine/owned-process-tree.py', electron, bundle], () => files);
