import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

const contractPath = 'docs/testing/R16-RUNTIME-PORT-WORKBENCH-TICK.json';
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
const sourcePath = contract.source as string, source = JSON.parse(readFileSync(sourcePath, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.deepEqual(source.changedInputs, []); assert.deepEqual(source.skips, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt), appRoot = join(prior, 'app');
const base = resolve('artifacts/engine-functional/r16-runtime-port-workbench-tick'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
const originalPath = join(prior, 'probe.mjs'), original = readFileSync(originalPath, 'utf8');
let probe = original;
const edits: Array<{ before: string; after: string }> = [];
function replace(before: string, after: string) {
  assert.equal(probe.split(before).length, 2, before); probe = probe.replace(before, () => after); edits.push({ before, after });
}
replace(original.split('\n').find(line => line.startsWith('const out='))!, `const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};`);
replace('for(let cycle=0;cycle<30;cycle++){', 'for(let cycle=0;cycle<1;cycle++){');
replace('total:30,ticks:', 'total:1,ticks:');
replace("const runtime=await js('window.lifecycleRuntime');frames.push({frame,captures,", `const runtime=await js('window.lifecycleRuntime');const displayedTick=await js("Number(document.querySelector('.runtime-summary-grid article strong')?.textContent)");assert(Number.isSafeInteger(displayedTick));assert(displayedTick>(frames.at(-1)?.displayedTick??-1),'Workbench DOM Tick did not advance');frames.push({frame,displayedTick,captures,`);
replace('assert(runtime.tick-firstRuntime.tick>=120);', `assert(runtime.tick-firstRuntime.tick>=120);await wait("Number(document.querySelector('.runtime-summary-grid article strong')?.textContent)==="+runtime.tick);const pausedDisplayedTick=await js("Number(document.querySelector('.runtime-summary-grid article strong')?.textContent)");write('paused-workbench-tick',{displayedTick:pausedDisplayedTick,authoritativeTick:runtime.tick});assert.equal(pausedDisplayedTick,runtime.tick);`);
replace('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement', 'one-cycle-120-increasing-workbench-DOM-ticks-and-paused-authoritative-equality');
replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'ONE CYCLE SUPPLEMENTAL DOM TICK CHECK ONLY; no RSS qualification. Original workload description retained below: Mixed UI200/audio32 actual complete Workbench lifecycle.");
const entry = join(out, 'probe.mjs'); writeFileSync(entry, probe);
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(syntax.status, 0, syntax.stderr);
const manifest = join(out, 'specialization.json'); writeFileSync(manifest, JSON.stringify({ source: sourcePath, original: originalPath, originalSha256: hashFile(originalPath), candidate: entry, candidateSha256: hashFile(entry), edits, appRoot, productChange: false }, null, 2));
const electron = createRequire(import.meta.url)('electron') as string;
await runEngineGate('R16', contract.identity, 'runtime-port-workbench-tick', 'SUPPLEMENTAL_REAL_WORKBENCH_DOM_TICK_NOT_QUALIFICATION', [
  { id: 'actual-workbench120-increasing-displayed-ticks-and-paused-equality', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => child.kill(), 120000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    const raw = JSON.parse(readFileSync(join(out, 'workbench-result.json'), 'utf8')); assert.equal(exit, 0, JSON.stringify(raw)); assert.equal(raw.status, 'PASS'); assert.equal(raw.cycles, 1); assert.deepEqual(raw.errors, []);
    const rows = JSON.parse(readFileSync(join(out, 'cycles.json'), 'utf8')); assert.equal(rows.length, 1);
    const row = rows[0]; assert.equal(row.frames.length, 120); assert.equal(new Set(row.frames.map((f: { captureSha256: string }) => f.captureSha256)).size, 120);
    let previous = -1; for (const frame of row.frames) { assert(Number.isSafeInteger(frame.displayedTick) && frame.displayedTick > previous); previous = frame.displayedTick; }
    const paused = JSON.parse(readFileSync(join(out, 'paused-workbench-tick.json'), 'utf8')); assert.equal(paused.displayedTick, row.lastTick); assert.equal(paused.authoritativeTick, row.lastTick);
    assert.equal(row.audioClosed.starts, 32); assert.equal(row.audioClosed.stops, 32); assert.deepEqual(row.audioClosed.contexts, []);
    return { output: out, appRoot, specialization: manifest, frames: 120, firstDisplayedTick: row.frames[0].displayedTick, lastDisplayedTick: previous, paused, qualification: 'NOT_RUN' };
  } },
], [process.argv[1]!, contractPath, sourcePath, originalPath, ...Object.keys(source.hashes), ...Object.keys(source.artifactHashes), electron], () => readdirSync(out).filter(p => /\.(json|mjs|png)$/.test(p)).map(p => join(out, p)));
