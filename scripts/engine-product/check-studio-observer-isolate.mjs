import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { reconstructLifecycleRecords } from '../engine/lifecycle-record-writes.ts';

const methodPath = resolve(process.argv[2]), read = p => JSON.parse(readFileSync(p, 'utf8')), method = read(methodPath);
assert.equal(method.identity, 'studio-observer-isolate-specialization/1'); assert.equal(method.cycles, 3);
for (const [p, h] of Object.entries({ ...method.hashes, ...method.productSources, ...method.binaries })) assert.equal(hashFile(p), h, p);
const out = dirname(methodPath), prior = resolve('artifacts/engine-functional/r16-memory-amendment-workbench/run-pwu5k0');
const inputs = [process.argv[1], methodPath, ...Object.keys(method.hashes), ...Object.keys(method.productSources), ...Object.keys(method.binaries)];
for (const dpi of [1, 1.5, 2]) for (const kind of ['cdp', 'electron']) inputs.push(join(prior, `capture-pair-${dpi}-${kind}.png`));
for (const name of ['probe.mjs','worker.mjs']) {
  const checked = spawnSync(method.node, ['--check', join(out, name)], { encoding: 'utf8', windowsHide: true });
  assert.equal(checked.status, 0, checked.stderr);
}
const artifacts = () => readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => join(out, e.name));
await runEngineGate('N08', 'engine-product-development/1', 'studio-observer-isolate-preflight', 'DIAGNOSTIC_NOT_QUALIFICATION', [
  { id: 'three-original-lifetimes-transport-and-static-pixel-parity', async run() {
    const env = { ...process.env, NODE_OPTIONS: '', AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'compute') };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(method.electron, [method.entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', b => { stdout += b; process.stdout.write(b); }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 240000);
    const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, timedOut, stdout, stderr }, null, 2));
    assert(!timedOut); assert.equal(exit, 0, stderr);
    const result = read(join(out, 'workbench-result.json')); assert.equal(result.status, 'PASS'); assert.equal(result.cycles, 3); assert.deepEqual(result.errors, []);
    const rebuilt = reconstructLifecycleRecords(out); assert.equal(rebuilt.cycles, 3); assert.equal(rebuilt.observations, 7);
    const cycles = read(join(out, 'cycles.json')); assert.equal(cycles.reduce((n, c) => n + c.completedFrames, 0), 360);
    for (const row of cycles) {
      assert.equal(row.completedFrames, 120); assert(row.committedTicks >= 120);
      assert.equal(row.audioReady.starts - row.cycle * 32, 32); assert.equal(row.audioClosed.liveCursors, 0); assert.deepEqual(row.audioClosed.contexts, []);
      assert.equal(row.parent.pid, child.pid); assert.equal(row.afterCloseTree.rootPid, child.pid);
      assert(!row.afterCloseTree.processes.some(p => /^(game-runtime|ui-runtime-v2|studio-host-clock)[.]exe$/u.test(p.name)));
    }
    const transport = read(join(out, 'transport-preflight.json')); assert.equal(transport.rows.length, 4); assert(transport.rows.every(r => r.matched)); assert(transport.errorRejectedBoth);
    const counters = read(join(out, 'observer-isolate-counters.json')); assert.equal(counters.counters.peakMainPending, 1); assert.equal(counters.counters.peakCdpPending, 1);
    const pixels = spawnSync('python', ['-X', 'utf8', '-c',
      "import sys,json;from pathlib import Path;from PIL import Image;a,b=map(Path,sys.argv[1:]);rows=[]\nfor dpi in [1,1.5,2]:\n for kind in ['cdp','electron']:\n  name=f'capture-pair-{dpi}-{kind}.png'\n  with Image.open(a/name) as x,Image.open(b/name) as y: assert x.size==y.size and x.convert('RGBA').tobytes()==y.convert('RGBA').tobytes(),name\n  rows.append(name)\nprint(json.dumps(dict(status='PASS',pairs=rows)))", out, prior], { encoding: 'utf8', windowsHide: true });
    writeFileSync(join(out, 'pixel-comparison.json'), JSON.stringify({ exit: pixels.status, stdout: pixels.stdout, stderr: pixels.stderr }, null, 2));
    assert.equal(pixels.status, 0, pixels.stderr); assert.equal(JSON.parse(pixels.stdout).pairs.length, 6);
    return { receipt: join(out, 'workbench-result.json'), cycles: 3, frames: 360, staticPixelPairs: 6,
      counters, transport, originalAssertions: method.originalAssertions, qualification: 'NOT_RUN' };
  } },
], inputs, artifacts);
