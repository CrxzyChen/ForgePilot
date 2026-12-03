/** Real ordinary bootstrap and unchanged work, with an explicitly diagnostic I/O delay. */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { asynchronousObservationSource, observerAssertions } from './studio-observer-async-io.mjs';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { reconstructLifecycleRecords } from '../engine/lifecycle-record-writes.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const candidatePath = resolve(process.argv[2]), buildPath = resolve(process.argv[3]), preflightPath = resolve(process.argv[4]);
const candidate = read(candidatePath), build = read(buildPath), preflight = read(preflightPath);
assert.equal(build.status, 'BUILT_NOT_QUALIFIED'); assert.equal(hashFile(build.executable), build.binarySha256);
assert.equal(preflight.status, 'PASS'); assert.equal(preflight.cases.length, 4); assert(preflight.cases.every(c => c.status === 'PASS'));
for (const k of ['failures', 'skips', 'changedInputs']) assert.deepEqual(preflight[k], []);
const bindings = { ...candidate.sources, ...candidate.binaries, ...candidate.fixture, ...build.hashes, ...preflight.hashes, ...preflight.artifactHashes };
for (const [p, h] of Object.entries(bindings)) assert.equal(hashFile(p), h, p);
const baseline = resolve('artifacts/engine-product/N08/studio-startup-memory-matrix-pak3_umk/repetition-2');
const originalPath = join(baseline, 'probe.mjs'), original = readFileSync(originalPath, 'utf8');
const prior = resolve('artifacts/engine-functional/r16-memory-amendment-workbench/run-pwu5k0');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-observer-async-workbench-'));
const root = join(out, 'project'); cpSync(candidate.root, root, { recursive: true, errorOnExist: true, force: false });
const helper = resolve('scripts/engine-product/studio-observer-async-writer.mjs');
const transformed = asynchronousObservationSource(original, pathToFileURL(helper).href);
let source = transformed.source; const edits = [];
function change(before, after) { assert.equal(source.split(before).length, 2, before); source = source.replace(before, () => after); edits.push({ before, after }); }
change(JSON.stringify(join(baseline, 'startup-policy.json')), JSON.stringify(join(out, 'startup-policy.json')));
change(source.split('\n').find(l => l.startsWith('const out=')), 'const out=' + JSON.stringify(out) + ',root=' + JSON.stringify(root) + ',appRoot=' + JSON.stringify(candidate.appRoot) + ';');
change('for(let cycle=0;cycle<39;cycle++){', 'for(let cycle=0;cycle<3;cycle++){');
change('total:39,ticks:', 'total:3,ticks:');
change('const observationWriter=createObservationWriter(out);', `import {writeFile as asyncWriteFile,appendFile} from 'node:fs/promises';
let delayed=false;const observationWriter=createObservationWriter(out,{appendFile,async writeFile(path,value){
if(!delayed&&path.endsWith('cycle-0-pending.json')){delayed=true;await new Promise(r=>setTimeout(r,200));}
await asyncWriteFile(path,value);}});`);
assert.deepEqual(observerAssertions(source), observerAssertions(original));
let reversed = source;
for (const e of [...edits].reverse()) { assert.equal(reversed.split(e.after).length, 2); reversed = reversed.replace(e.after, () => e.before); }
assert.equal(reversed, transformed.source);
const entry = join(out, 'probe.mjs'), method = join(out, 'method.json');
writeFileSync(entry, source); writeFileSync(method, JSON.stringify({ identity: 'studio-observer-async-workbench/1', original: originalPath,
  originalSha256: hashFile(originalPath), transformation: transformed, edits, controlledDelayMs: 200,
  originalAssertions: transformed.originalAssertions, cycles: 3, qualification: 'NOT_RUN' }, null, 2));
const checked = spawnSync(candidate.node, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(checked.status, 0, checked.stderr);
const inputs = [process.argv[1], candidatePath, buildPath, preflightPath, originalPath, helper, entry, method, build.executable,
  ...Object.keys(bindings), 'scripts/engine-product/studio-observer-async-io.mjs', 'docs/development/contracts/N08-STUDIO-OBSERVER-ASYNC-IO.md'];
for (const dpi of [1, 1.5, 2]) for (const kind of ['cdp', 'electron']) inputs.push(join(prior, `capture-pair-${dpi}-${kind}.png`));
await runEngineGate('N08', 'engine-product-development/1', 'studio-observer-async-workbench', 'DELAYED_OBSERVER_IO_FUNCTIONAL_NOT_MEMORY_QUALIFICATION', [
  { id: 'three-real-lifetimes-async-delay-audio-frames-pixels-retirement', async run() {
    const env = { ...process.env, NODE_OPTIONS: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'compute') }; delete env.ELECTRON_RUN_AS_NODE;
    for (const k of Object.keys(env)) if (k.startsWith('AIGAME_STUDIO_') && k.includes('GATE')) delete env[k];
    const child = spawn(build.executable, ['--development', candidate.electron, entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false, stopped = false;
    child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const handshake = setInterval(() => {
      if (!stopped && existsSync(join(out, 'workbench-result.json'))) {
        writeFileSync(join(out, 'observer-stopped.json'), JSON.stringify({ diagnosticOnly: true, numericObserver: 'NOT_RUN' })); stopped = true;
      }
    }, 100);
    const timer = setTimeout(() => { timedOut = true; spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); }, 240000);
    const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => { clearTimeout(timer); clearInterval(handshake); });
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, timedOut, stdout, stderr }, null, 2));
    assert(!timedOut); assert.equal(exit, 0, stderr);
    const result = read(join(out, 'workbench-result.json')); assert.equal(result.status, 'PASS'); assert.equal(result.cycles, 3);
    assert.deepEqual(result.errors, []); assert.deepEqual(result.consoleErrors, []);
    const startup = read(join(out, 'startup-policy.json')); assert.equal(startup.parent, child.pid); assert.equal(startup.flags, '--max-semi-space-size=4');
    const rebuilt = reconstructLifecycleRecords(out); assert.equal(rebuilt.cycles, 3); assert.equal(rebuilt.observations, 7);
    const cycles = read(join(out, 'cycles.json'));
    for (const row of cycles) {
      assert.equal(row.completedFrames, 120); assert(row.committedTicks >= 120); assert.equal(row.parent.pid, startup.pid);
      assert.equal(row.afterCloseTree.rootPid, child.pid); assert.equal(row.audioReady.starts - row.cycle * 32, 32);
      assert.equal(row.audioClosed.liveCursors, 0); assert.deepEqual(row.audioClosed.contexts, []);
      assert(!row.afterCloseTree.processes.some(p => /^(game-runtime|ui-runtime-v2|studio-host-clock)[.]exe$/u.test(p.name)));
    }
    const io = readFileSync(join(out, 'observer-io.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    io.forEach((row, i) => { assert.equal(row.sequence, i); assert.equal(row.status, 'WRITTEN'); if (i) assert(row.startedAt >= io[i - 1].completedAt); });
    const delayed = io.find(r => r.path.endsWith('cycle-0-pending.json')); assert(delayed.durationMs >= 190);
    const pixels = spawnSync('python', ['-X', 'utf8', '-c',
      "import sys,json;from pathlib import Path;from PIL import Image;a,b=map(Path,sys.argv[1:]);rows=[]\nfor dpi in [1,1.5,2]:\n for kind in ['cdp','electron']:\n  name=f'capture-pair-{dpi}-{kind}.png'\n  with Image.open(a/name) as x,Image.open(b/name) as y: assert x.size==y.size and x.convert('RGBA').tobytes()==y.convert('RGBA').tobytes(),name\n  rows.append(name)\nprint(json.dumps(dict(status='PASS',pairs=rows)))", out, prior], { encoding: 'utf8', windowsHide: true });
    writeFileSync(join(out, 'pixels.json'), JSON.stringify({ exit: pixels.status, stdout: pixels.stdout, stderr: pixels.stderr }));
    assert.equal(pixels.status, 0, pixels.stderr); assert.equal(JSON.parse(pixels.stdout).pairs.length, 6);
    return { receipt: join(out, 'workbench-result.json'), startup, cycles: 3, frames: 360, staticPixelPairs: 6,
      originalAssertions: transformed.originalAssertions, ioRecords: io.length, controlledWriteMs: delayed.durationMs, qualification: 'NOT_RUN' };
  } },
], inputs, () => readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => join(out, e.name)));
