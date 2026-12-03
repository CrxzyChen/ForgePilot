import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const sourcePath = process.argv[2]!;
const source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.status, 'FAIL');
assert.equal(source.cases[0].status, 'PASS');
assert.deepEqual(source.changedInputs, []);
for (const [path, hash] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(path), hash, path);
const prior = dirname(source.cases[0].details.receipt);
const base = resolve('artifacts/engine-functional/r16-full-state-queue-occupancy');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project'), appRoot = join(out, 'app');
cpSync(join(prior, 'project'), root, { recursive: true });
mkdirSync(join(appRoot, 'dist/electron'), { recursive: true });
for (const name of ['target', 'templates', 'schemas', 'third-party', 'assets']) symlinkSync(resolve(name), join(appRoot, name), 'junction');
for (const entry of readdirSync(join(prior, 'app/dist/electron'), { withFileTypes: true })) {
  const from = join(prior, 'app/dist/electron', entry.name), to = join(appRoot, 'dist/electron', entry.name);
  if (entry.name === 'preload') cpSync(from, to, { recursive: true });
  else if (entry.isDirectory()) symlinkSync(from, to, 'junction');
  else cpSync(from, to);
}
const preload = join(appRoot, 'dist/electron/preload/preload.cjs');
const originalPreload = join(prior, 'app/dist/electron/preload/preload.cjs');
const observerPath = 'scripts/engine/r16-full-state-queue-observer.cjs';
const suffix = '\n' + readFileSync(observerPath, 'utf8');
writeFileSync(preload, readFileSync(originalPreload, 'utf8') + suffix);
const originalProbe = join(prior, 'probe.mjs');
let probe = readFileSync(originalProbe, 'utf8');
const edits: Array<{ before: string; after: string }> = [];
function change(before: string, after: string) {
  assert.equal(probe.split(before).length, 2, before);
  probe = probe.replace(before, () => after); edits.push({ before, after });
}
const paths = probe.split('\n').find(line => line.startsWith('const out='))!;
change(paths, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
change('for(let cycle=0;cycle<30;cycle++){', 'for(let cycle=0;cycle<6;cycle++){');
change('total:30,ticks:', 'total:6,ticks:');
change('same-real-Workbench-parent-30-cycles120-', 'same-real-Workbench-parent-6-cycles120-');
change("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);write('queue-'+cycle,await js('window.r16FullStateQueue.snapshot()'));console.log");
change("scope:'Mixed UI200/audio32", "scope:'SIX-CYCLE QUEUE INSTRUMENTATION ONLY; not memory qualification. Mixed UI200/audio32");
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
for (const path of [entry, preload]) {
  const syntax = spawnSync(process.execPath, ['--check', path], { encoding: 'utf8', windowsHide: true });
  assert.equal(syntax.status, 0, syntax.stderr);
}
const specialization = join(out, 'specialization.json');
writeFileSync(specialization, JSON.stringify({ sourcePath, originalProbe, originalProbeSha256: hashFile(originalProbe),
  entry, entrySha256: hashFile(entry), edits, originalPreload, originalPreloadSha256: hashFile(originalPreload),
  preload, preloadSha256: hashFile(preload), observerPath, suffix, productChange: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
const files = [entry, preload, specialization];
await runEngineGate('R16', 'r16-full-state-queue-occupancy/1', 'full-state-queue-occupancy', 'SIX_CYCLE_QUEUE_ATTRIBUTION_NOT_QUALIFICATION', [
  { id: 'six-complete-original-workload-and-ordered-queue-counters', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', b => { stdout += b; process.stdout.write(b); });
    child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 300000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    reconstructLifecycleRecords(out);
    files.push(...readdirSync(out).filter(name => /[.](json|png)$/.test(name)).map(name => join(out, name)));
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 6); assert.deepEqual(raw.errors, []);
    const snapshots = Array.from({ length: 6 }, (_, i) => JSON.parse(readFileSync(join(out, `queue-${i}.json`), 'utf8')));
    let previous = 0;
    for (const rows of snapshots) {
      assert.equal(rows.length, 1, 'Expected original single complete-state observer');
      const row = rows[0]; assert.equal(row.invalid, 0); assert.equal(row.histogram.length, 257);
      assert.equal(row.histogram.reduce((n: number, v: number) => n + v, 0), row.sent);
      assert(row.sent - previous >= 120); assert(row.acknowledged <= row.sent && row.sent - row.acknowledged <= 256);
      previous = row.sent;
    }
    return { output: out, specialization, cycles: 6, queue: snapshots.at(-1)[0], qualification: 'NOT_RUN' };
  } },
], [...new Set([process.argv[1]!, sourcePath, observerPath, 'docs/testing/R16-FULL-STATE-QUEUE-OCCUPANCY.json',
  'scripts/engine/lifecycle-record-writes.ts', electron, ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes)])], () => files);
