/** Bounded ordinary native window acceptance, using public host controls and semantic replay. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeGameHostClient } from '../studio/runtime-host/adapters/native-game-host-client.ts';

const fixtureDirectory = resolve(process.argv[2] ?? '');
const output = resolve(process.argv[3] ?? '');
const binary = resolve(process.argv[4] ?? 'target/debug/ai-game-player.exe');
assert(process.argv[2] && process.argv[3], 'Pass fixture directory and fresh output directory.');
const scope = relative(resolve('artifacts'), output);
assert(scope && !scope.startsWith('..') && !isAbsolute(scope) && !existsSync(output));
mkdirSync(output, { recursive: true });
const hashFile = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const fixture = JSON.parse(readFileSync(join(fixtureDirectory, 'fixture.json'), 'utf8'));
const packagePath = fixture.packagePath;
const observation = join(output, 'observation.json');
const owner = 'preview:complete-character-budget';
const report = { version: 'n14-character-ordinary-window/1', status: 'RUNNING', host: 'Player',
  root: fixture.root, binary, packagePath, sourceHash: fixture.sourceHash, controls: [],
  hashes: { [binary]: hashFile(binary), [packagePath]: hashFile(packagePath), [import.meta.filename]: hashFile(import.meta.filename) },
  scope: 'Ordinary native rendering/simulation window. Semantic replay is not physical input-to-photon measurement.',
  background: 'Existing user Studio review window remains open; test never controls or closes it.' };
const tape = { version: 'native-input-replay/1', events: [
  { atMs: 6000, action: 'input:primary-action', value: 1 }, { atMs: 6150, action: 'input:primary-action', value: 0 },
  { atMs: 10500, action: 'input:primary-action', value: 1 }, { atMs: 10650, action: 'input:primary-action', value: 0 },
  { atMs: 15000, action: 'input:primary-action', value: 1 }, { atMs: 15150, action: 'input:primary-action', value: 0 },
  { atMs: 19000, action: 'input:hide-character', value: 1 }, { atMs: 19150, action: 'input:hide-character', value: 0 },
  { atMs: 21500, action: 'input:hide-character', value: 1 }, { atMs: 21650, action: 'input:hide-character', value: 0 },
  { atMs: 24000, action: 'input:primary-action', value: 1 }, { atMs: 24150, action: 'input:primary-action', value: 0 },
] };
writeFileSync(join(output, 'input-replay.json'), JSON.stringify(tape, null, 2));
let child, client, exited, stderr = '', stdout = '';
const started = performance.now();
try {
  const env = { ...process.env, AIGAME_NATIVE_INPUT_REPLAY: JSON.stringify(tape) };
  for (const key of Object.keys(env)) if (key.startsWith('BLENDER_') || key.startsWith('MPFB_')) delete env[key];
  child = spawn(binary, ['--package', packagePath, '--native-host-stdio', 'native-game-host/1',
    '--native-host-owner', owner, '--native-host-observation', JSON.stringify({ version: 'native-game-host-observation/1', frames: 8192, report: observation })],
  { windowsHide: true, env });
  exited = new Promise((done, fail) => { child.once('error', fail); child.once('close', (code, signal) => done({ code, signal })); });
  child.stderr.on('data', bytes => { stderr += bytes; });
  child.stdout.on('data', bytes => { stdout += bytes; });
  client = new NativeGameHostClient(child, owner);
  report.ready = await client.ready; report.readyMs = performance.now() - started;
  const readyAt = performance.now();
  async function control(operation) {
    const at = performance.now(); const reply = await client.request(operation);
    report.controls.push({ operation, elapsedMs: performance.now() - at, atMs: performance.now() - readyAt, reply });
    assert.notEqual(reply.status, 'FAILED'); assert.notEqual(reply.status, 'REJECTED');
    return reply;
  }
  async function until(ms) { const remaining = ms - (performance.now() - readyAt); if (remaining > 0) await delay(remaining); }
  await until(3000); await control('read-state');
  await until(4500); const paused = await control('pause');
  assert.equal(paused.state.paused, true);
  await delay(180); const held = await control('read-state');
  assert.equal(held.state.tick, paused.state.tick, 'Paused simulation must not continue.');
  const step = await control('step'); assert.equal(step.state.tick, held.state.tick + 1);
  await control('resume');
  for (const ms of [8000, 12500, 17000, 20500, 23500, 27000]) { await until(ms); await control('read-state'); }
  await until(29000); await control('close');
  report.exit = await exited;
  assert.deepEqual(report.exit, { code: 0, signal: null });
  assert.equal(client.terminalError, null);
  for (const key of ['workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']) assert.equal(client.terminal[key], true);
  report.terminal = client.terminal;
  const data = JSON.parse(readFileSync(observation, 'utf8'));
  assert.equal(data.failure, null);
  // Ordinary host-close is intentionally outside the bounded profile-window drain.
  assert.equal(data.frameProfileRetirement, null);
  assert.equal(data.commitLedgerWorkerClosed, true);
  assert.equal(data.inputReplay.remaining, 0);
  assert.equal(data.inputReplay.receipts.length, tape.events.length);
  assert(data.inputReplay.receipts.every(row => row.accepted));
  // Inspection-only controller fields are absent from the ordinary build.
  assert.equal(data.controllerWindowConstruction, null);
  for (const key of ['workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']) assert.equal(data.retirement[key], true);
  const rows = data.observation.presentationRows;
  assert(rows.length > 240, 'Actual window must present a substantive animation sequence.');
  assert.equal(data.observation.overflow, false);
  const intervals = rows.slice(1).map((row, i) => (row[1] - rows[i][1]) / 1000);
  const quantile = (values, fraction) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
  report.metrics = { frames: data.framesPresented, ticks: data.ticksExecuted,
    intervalP50Ms: quantile(intervals, .5), intervalP95Ms: quantile(intervals, .95), intervalP99Ms: quantile(intervals, .99), maxIntervalMs: Math.max(...intervals),
    controlP95Ms: quantile(report.controls.map(row => row.elapsedMs), .95),
    replayLatenessMaxMs: Math.max(...data.inputReplay.receipts.map(row => row.actualMs - row.plannedMs)),
    gpu: data.gpuFrameTimings.status, encodedBudget: data.resourceBudget ?? null };
  report.observation = { path: observation, sha256: hashFile(observation) };
  report.status = 'PASS_ORDINARY_WINDOW_LIFECYCLE';
  report.performanceQualification = 'MEASURED_NOT_60_HZ_OR_240_FPS_QUALIFIED';
} catch (error) { report.status = 'FAIL'; report.error = String(error.stack ?? error); process.exitCode = 1; }
finally {
  if (client && !client.closed) { try { await client.request('close'); } catch (error) { report.closeError = String(error); } }
  if (child && child.exitCode === null && child.signalCode === null) {
    const closed = await Promise.race([exited, delay(10000).then(() => null)]);
    if (!closed) { child.kill(); report.forcedCleanup = true; report.status = 'FAIL'; process.exitCode = 1; await exited; }
  }
  client?.detach();
  writeFileSync(join(output, 'stdout.log'), stdout); writeFileSync(join(output, 'stderr.log'), stderr);
  report.elapsedMs = performance.now() - started;
  writeFileSync(join(output, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ output, status: report.status, metrics: report.metrics, error: report.error }));
}
