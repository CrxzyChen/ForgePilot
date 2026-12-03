/** Actual Studio main/preload/renderer and toolbar; isolated project and user data only. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { app } from 'electron';
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { out, root, mainEntry } = config;
const observations = join(out, 'observations'); mkdirSync(observations, { recursive: true });
process.env.AIGAME_STUDIO_ROOT = resolve('.');
process.env.AIGAME_STUDIO_USER_DATA = join(out, 'user-data');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY = join(out, 'compute');
process.env.AIGAME_NATIVE_PREVIEW_OBSERVATION = JSON.stringify({ version: 'native-game-host-observation/1', frames: 8192, directory: observations });
process.env.AIGAME_NATIVE_INPUT_REPLAY = readFileSync(config.inputReplay, 'utf8');
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const report = { version: 'project-budget-character-studio/1', status: 'RUNNING', root, mainEntry, controls: [],
  scope: 'Ordinary Studio toolbar and native Player preview; existing user Studio is untouched. Synthetic semantic input, not physical input latency.' };
let win, started = false, stopped = false;
const js = code => win.webContents.executeJavaScript(code).catch(error=>{throw Error(code+'\n'+error);});
const runButton = `document.querySelector(${JSON.stringify('.titlebar-run button[title="运行游戏"]')})`;
async function startOrdinary() {
  await wait(`!!(${runButton}) && !(${runButton}).disabled`);
  await js(`(${runButton}).click()`);
  await wait('document.querySelector("[data-native-preview]")?.dataset.nativePreview==="running"');
  return command('status');
}
async function wait(expression, timeout = 90000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) { if (await js(expression)) return; await delay(100); }
  throw Error('WAIT_FAILED: ' + expression);
}
async function command(action) {
  const start = performance.now();
  for (;;) {
    const result = await js(`window.aiGameStudio.workspace.nativePreview(${JSON.stringify(root)},${JSON.stringify('player.preview.' + action)},{})`);
    if (!result.ok && result.error?.code === 'NATIVE_PREVIEW_BRIDGE_BUSY' && performance.now() - start < 5000) { await delay(40); continue; }
    assert(result.ok, JSON.stringify(result.error));
    report.controls.push({ action, elapsedMs: performance.now() - start, state: result.value }); return result.value;
  }
}
async function run() {
  if (started) return; started = true;
  const startedAt = performance.now();
  try {
    const running = await startOrdinary(); report.running = running;
    const begin = performance.now(); report.readyMs = begin - startedAt;
    const until = async ms => { const remaining = ms - (performance.now() - begin); if (remaining > 0) await delay(remaining); };
    await until(3500); const paused = await command('pause'); assert.equal(paused.status, 'paused');
    await delay(180); const held = await command('status'); assert.equal(held.tick, paused.tick);
    const step = await command('step'); assert.equal(step.tick, held.tick + 1); await command('resume');
    for (const ms of [8500, 13000, 18000, 23000, 27000]) { await until(ms); await command('status'); }
    await until(29000); report.stopped = await command('stop'); stopped = true;
    assert.equal(report.stopped.error, null); assert.equal(report.stopped.forced, false); assert.equal(report.stopped.processRetired, true);
    for (const key of ['workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']) assert.equal(report.stopped.terminal[key], true);
    const path = join(observations, running.owner.replace(':', '-') + '.json');
    const data = JSON.parse(readFileSync(path, 'utf8')); report.observation = path;
    assert.equal(data.failure, null); assert.equal(data.frameProfileRetirement, null, 'Ordinary close has no inspection retirement snapshot.');
    assert.equal(data.commitLedgerWorkerClosed, true); assert.equal(data.controllerWindowConstruction, null, 'Inspection-only controller diagnostics remain absent in ordinary builds.');
    assert.equal(data.inputReplay.remaining, 0); assert(data.inputReplay.receipts.every(row => row.accepted));
    for (const key of ['workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']) assert.equal(data.retirement[key], true);
    const rows = data.observation.presentationRows; assert(rows.length > 240); assert.equal(data.observation.overflow, false);
    const values = rows.slice(1).map((row, i) => (row[1] - rows[i][1]) / 1000);
    const q = (v, p) => v.toSorted((a, b) => a - b)[Math.ceil(v.length * p) - 1];
    report.metrics = { frames: data.framesPresented, ticks: data.ticksExecuted, intervalP50Ms: q(values, .5), intervalP95Ms: q(values, .95),
      intervalP99Ms: q(values, .99), maxIntervalMs: Math.max(...values), controlP95Ms: q(report.controls.map(row => row.elapsedMs), .95),
      replayLatenessMaxMs: Math.max(...data.inputReplay.receipts.map(row => row.actualMs - row.plannedMs)) };
    const restarted = await startOrdinary(); stopped = false; assert.equal(restarted.status, 'running'); assert.notEqual(restarted.owner, running.owner); await delay(500); report.reopened = await command('stop'); stopped = true; assert.equal(report.reopened.processRetired, true); assert.equal(report.reopened.forced, false); assert.equal(report.reopened.error, null); report.status = 'PASS_ORDINARY_STUDIO_WINDOW';
    report.performanceQualification = 'MEASURED_NOT_60_HZ_OR_240_FPS_QUALIFIED';
  } catch (error) { report.status = 'FAIL'; report.error = String(error.stack ?? error); }
  finally {
    if (!stopped) { try { report.cleanup = await command('stop'); } catch (error) { report.cleanupError = String(error); } }
    try { writeFileSync(join(out, 'final.png'), (await win.webContents.capturePage()).toPNG()); } catch {}
    report.elapsedMs = performance.now() - startedAt;
    writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2));
    win?.destroy(); app.exit(report.status === 'PASS_ORDINARY_STUDIO_WINDOW' ? 0 : 1);
  }
}
app.on('browser-window-created', (_event, window) => {
  if (win) return; win = window; win.setSize(1440, 920);
  win.webContents.once('did-finish-load', () => { win.showInactive(); void run(); });
});
await import(pathToFileURL(mainEntry).href);
