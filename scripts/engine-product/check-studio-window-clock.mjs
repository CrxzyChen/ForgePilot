/** One real ordinary Studio window; callback and commit clocks remain separate. */
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:net';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
import { referenceMachine } from '../engine/reference-machine.ts';

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const preparedPath = resolve(process.argv[2]), p = read(preparedPath);
assert.equal(p.identity, 'n08-studio-window-clock-prepared/1'); assert.equal(p.status, 'PREPARED_NOT_RUN');
for (const [file, h] of Object.entries({ ...p.sourceHashes, ...p.artifactHashes, ...p.projectHashes })) assert.equal(hashFile(file), h, file);
const hardware = referenceMachine(); assert.equal(hardware.id, p.referenceId);
const out = mkdtempSync(join(dirname(preparedPath), 'capture-')), rawPath = join(out, 'result.json');
const artifacts = [], save = (name, data) => { const file = join(out, name + '.json'); writeFileSync(file, JSON.stringify(data, null, 2)); if (!artifacts.includes(file)) artifacts.push(file); return file; };
save('hardware', hardware);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const port = server.address().port; await new Promise(resolve => server.close(resolve));
const probe = resolve('scripts/engine/r18-owned-process-snapshot.py');
const state = { status: 'NOT_STARTED', qualification: 'NOT_RUN' }, owned = new Map();
let child, terminal = false, exitPromise, cdp, normal = false;
function saveState() { save('result', state); }
async function connect(url) {
  const ws = new WebSocket(url); await new Promise((yes, no) => { ws.addEventListener('open', yes, { once: true }); ws.addEventListener('error', no, { once: true }); });
  let id = 0; const waiting = new Map();
  ws.addEventListener('message', event => { const value = JSON.parse(event.data), pending = waiting.get(value.id); if (!pending) return; clearTimeout(pending.timer); waiting.delete(value.id); if (value.error) pending.reject(Error(JSON.stringify(value.error))); else pending.resolve(value.result); });
  return { call(method, params = {}) { return new Promise((resolve, reject) => { const next = ++id, timer = setTimeout(() => { waiting.delete(next); reject(Error('CDP_TIMEOUT:' + method)); }, 20000); waiting.set(next, { resolve, reject, timer }); ws.send(JSON.stringify({ id: next, method, params })); }); },
    close() { for (const pending of waiting.values()) { clearTimeout(pending.timer); pending.reject(Error('CDP_CLOSED')); } waiting.clear(); ws.close(); } };
}
async function evaluate(expression) { const r = await cdp.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); assert(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value; }
async function wait(expression, seconds = 30) { const end = performance.now() + seconds * 1000; while (performance.now() < end && !terminal) { if (await evaluate(expression)) return; await delay(200); } throw Error('WAIT_FAILED:' + expression); }
async function command(name, args = {}) { const r = await evaluate(`window.aiGameStudio.workspace.execute(${JSON.stringify(name)},${JSON.stringify(args)})`); assert(r.ok, JSON.stringify(r.error)); return r.value.data; }
async function click(selector, text) { assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`), 'MISSING_UI:' + text); }
function snapshot() {
  const r = JSON.parse(execFileSync('python', [probe, 'snapshot', String(child.pid)], { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
  for (const row of r.processes) if (row.status === 'MEASURED') owned.set(row.pid + ':' + row.birth, { pid: row.pid, birth: row.birth, name: row.name });
  const natives = r.processes.filter(row => row.status === 'MEASURED' && row.name.toLowerCase() === 'game-runtime.exe');
  r.nativeIdentities = JSON.parse(execFileSync('python', ['-c', 'import json,sys,psutil; rows=json.loads(sys.argv[1]); out=[]\nfor r in rows:\n p=psutil.Process(r["pid"]); assert p.create_time()==r["birth"]; out.append(dict(pid=p.pid,birth=p.create_time(),executable=p.exe(),args=p.cmdline()))\nprint(json.dumps(out))', JSON.stringify(natives)], { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
  for (const row of r.nativeIdentities) { assert.equal(resolve(row.executable).toLowerCase(), resolve(p.runtime.path).toLowerCase()); assert.equal(hashFile(row.executable), p.runtime.sha256); }
  return r;
}
const geometry = `(()=>{const v=document.querySelector('.game-runtime-editor > .engine-viewport'),c=v?.querySelector('.engine-viewport-webgl'),b=v?.querySelector('.engine-viewport-overlay'),u=document.querySelector('[data-game-ui]');if(!v||!c||!b||!u)return null;const r=v.getBoundingClientRect(),ur=u.getBoundingClientRect();return {dpi:devicePixelRatio,inner:[innerWidth,innerHeight],viewport:r.toJSON(),ui:ur.toJSON(),inactiveWebglBacking:[c.width,c.height],background:{renderer:b.dataset.renderer,backing:[b.width,b.height]},paints:[...u.querySelectorAll('canvas.native-ui2-pixels')].map(e=>({id:e.closest('[data-ui-id]')?.dataset.uiId,backing:[e.width,e.height],css:[parseFloat(e.style.width),parseFloat(e.style.height)]})),ready:u.dataset.gameUi,rows:document.querySelectorAll('[data-ui-id^=row-]').length,cornerVisible:[[r.x+4,r.y+4],[r.right-4,r.y+4],[r.x+4,r.bottom-4],[r.right-4,r.bottom-4]].every(([x,y])=>v.contains(document.elementFromPoint(x,y))),audio:window.__n08Audio()};})()`;
function checkGeometry(g) {
  assert(g); assert.equal(g.dpi, 1); assert.equal(g.background.renderer, 'canvas2d'); assert.deepEqual(g.background.backing, [1, 1]); assert.equal(g.ready, 'ready'); assert.equal(g.rows, 20);
  assert(g.paints.length >= 20); assert.equal(g.paints.filter(p => p.id?.startsWith('row-')).length, 20);
  for (const paint of g.paints) { assert(paint.id); assert(paint.backing.every(n => Number.isInteger(n) && n > 0)); assert.deepEqual(paint.backing, paint.css.map(n => Math.ceil(n * g.dpi))); }
  for (const r of [g.viewport, g.ui]) { assert.equal(r.width, 1280); assert.equal(r.height, 720); assert(r.x >= 0 && r.y >= 0 && r.right <= g.inner[0] && r.bottom <= g.inner[1]); }
  assert.equal(g.cornerVisible, true);
}
const p95 = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1];
function measure(source) {
  const ledger = source.ledger.report, clock = ledger.completionClock, draw = source.draws;
  assert.equal(ledger.version, 'studio-native-commit-ledger/1'); assert.equal(ledger.capacity, 43200);
  assert(Number.isSafeInteger(ledger.afterTick) && ledger.afterTick <= ledger.capacity);
  assert.equal(ledger.status, 'COMPLETE'); assert.equal(ledger.closed, true); assert.equal(ledger.failure, null); assert.equal(ledger.omitted, 0); assert.equal(ledger.beforeTick, 0);
  assert.equal(clock.version, 'studio-native-commit-clock/1'); assert.equal(clock.sourceVersion, 'native-session-timing-clock/1'); assert.equal(clock.status, 'COMPLETE'); assert.equal(clock.failure, null); assert.equal(clock.omitted, 0);
  assert.equal(clock.origin, 'NATIVE_SESSION_TIMING_ENABLED'); assert.equal(clock.received, true); assert.equal(clock.capacity, 43200);
  assert.equal(clock.commits.length, ledger.afterTick); assert.equal(ledger.commits.length, ledger.afterTick);
  const times = new Map(); let previous = BigInt(0);
  for (const [i, row] of clock.commits.entries()) { assert.equal(row.tick, i + 1); assert.equal(ledger.commits[i].tick, row.tick); assert.match(row.completedAtNs, /^(0|[1-9]\d*)$/u); const at = BigInt(row.completedAtNs); assert(at >= previous && at <= BigInt('18446744073709551615')); previous = at; times.set(row.tick, at); }
  assert(times.has(120) && times.has(720)); const elapsed = times.get(720) - times.get(120); assert(elapsed > BigInt(0));
  const gaps = Array.from({ length: 600 }, (_, i) => Number(times.get(i + 121) - times.get(i + 120)) / 1e6);
  assert.equal(draw.status, 'CAPTURED'); assert.equal(draw.frames.length, 1320); assert.equal(draw.failedDraws, 0); assert.equal(draw.failure, undefined);
  assert.equal(draw.owner.session, ledger.session); assert.equal(draw.owner.revision, ledger.revision);
  assert(Number.isSafeInteger(draw.owner.generation) && draw.owner.generation > 0);
  let lastCut = 0, lastCutId = 0, lastTick = 0, lastStart = 0; const ids = new Set();
  for (const [i, frame] of draw.frames.entries()) { assert.equal(frame.ordinal, i + 1); assert(!ids.has(frame.drawId)); ids.add(frame.drawId); assert([frame.tick, frame.committedThrough, frame.cutId].every(n => Number.isSafeInteger(n) && n >= 0)); assert(frame.cutId >= lastCutId); assert(frame.tick >= lastTick && frame.tick <= frame.committedThrough && frame.committedThrough >= lastCut && frame.committedThrough <= ledger.afterTick); assert(Number.isFinite(frame.drawStartMs) && frame.drawStartMs >= lastStart && Number.isFinite(frame.drawEndMs) && frame.drawEndMs >= frame.drawStartMs); lastCutId = frame.cutId; lastCut = frame.committedThrough; lastTick = frame.tick; lastStart = frame.drawStartMs; }
  const selected = draw.frames.slice(120, 720), cadence = selected.map((r, i) => r.drawStartMs - draw.frames[i + 119].drawStartMs);
  return { status: 'MEASURED', qualification: 'NOT_RUN', commits: ledger.afterTick, drawCallbacks: 1320, reusedPixels: draw.frames.filter(r => r.reusedPixels).length,
    commitWindow: { ticks: [120, 720], intervals: 600, elapsedNs: String(elapsed), commitsPerSecond: 600e9 / Number(elapsed), gapP95Ms: p95(gaps), gapMaxMs: Math.max(...gaps) },
    drawWindow: { callbacks: [121, 720], samples: 600, callbackP95Ms: p95(selected.map(r => r.drawEndMs - r.drawStartMs)), startCadenceP95Ms: p95(cadence), startCadenceMaxMs: Math.max(...cadence) },
    scope: 'Native commit hook and EngineViewport CPU callbacks, including explicit pixel reuse. Not UI raster, complete GPU frame, OS/compositor presents or physical input latency.' };
}
function rejectCorruption() {
  const mutations = [
    ['clock-missing', s => { delete s.ledger.report.completionClock; }],
    ['clock-failed', s => { s.ledger.report.completionClock.failure = 'CLOCK_REVERSED'; }],
    ['clock-reversed', s => { s.ledger.report.completionClock.commits[150].completedAtNs = '0'; }],
    ['clock-overflow', s => { s.ledger.report.completionClock.commits.at(-1).completedAtNs = '18446744073709551616'; }],
    ['commit-missing', s => { s.ledger.report.completionClock.commits.splice(150, 1); }],
    ['ledger-truncated', s => { s.ledger.report.status = 'TRUNCATED'; }],
    ['foreign-draw-owner', s => { s.draws.owner.session = 'session:foreign'; }],
    ['duplicate-draw-id', s => { s.draws.frames[1].drawId = s.draws.frames[0].drawId; }],
    ['future-frontier', s => { s.draws.frames[150].committedThrough = s.ledger.report.afterTick + 1; }],
    ['regressing-cut', s => { s.draws.frames[150].cutId = 0; }],
    ['draw-time-reversed', s => { s.draws.frames[150].drawEndMs = 0; }],
    ['missing-draw', s => { s.draws.frames.splice(150, 1); }],
  ];
  for (const [name, mutate] of mutations) { const copy = structuredClone({ ledger: state.ledger, draws: state.draws }); mutate(copy); assert.throws(() => measure(copy), undefined, name); }
  return mutations.map(([name]) => name);
}
await runEngineGate('N08', 'engine-product-development/1', 'studio-window-commit-clock', 'ACTUAL_ORDINARY_WINDOW_CALLBACK_AND_COMMIT_BASELINE_NOT_PRESENTATION_QUALIFICATION', [{ id: 'ordinary-mixed-1320-draws-native-clock-and-normal-retirement', async run() {
  try {
    const env = { ...process.env, NODE_OPTIONS: '', AIGAME_STUDIO_ROOT: p.app, AIGAME_STUDIO_USER_DATA: join(out, 'profile'), AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'compute'), AIGAME_STUDIO_UI2_GATE_PROJECT: p.project, N08_WINDOW_OUTPUT: out }; delete env.ELECTRON_RUN_AS_NODE;
    child = spawn(p.bootstrap, ['--development', p.electron, p.entry, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    assert(child.pid); exitPromise = new Promise((yes, no) => { child.once('error', no); child.once('exit', (code, signal) => { terminal = true; yes({ code, signal }); }); });
    state.pid = child.pid; state.status = 'RUNNING'; saveState();
    for (const [name, stream] of [['stdout', child.stdout], ['stderr', child.stderr]]) { const file = join(out, name + '.log'); writeFileSync(file, ''); artifacts.push(file); let size = 0; stream.on('data', bytes => { size += bytes.length; if (size <= 4 * 1024 * 1024) appendFileSync(file, bytes); else state.logOverflow = true; }); }
    let target; const deadline = performance.now() + 90000;
    while (performance.now() < deadline && !terminal) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.startsWith('file:')); if (target) break; } catch { /* Owned child may still be starting. */ } await delay(200); }
    assert(target, 'PRIVATE_RENDERER_MISSING'); cdp = await connect(target.webSocketDebuggerUrl);
    await wait('!!document.querySelector(".main-menu")', 60);
    const metadataStart = performance.now(), metadataFiles = ['startup.json', 'geometry.json'].map(name => join(out, name));
    while (!terminal && performance.now() - metadataStart < 30000 && !metadataFiles.every(existsSync)) await delay(50);
    state.metadataReadiness = { waitedMs: performance.now() - metadataStart, files: metadataFiles.map(file => ({ file, exists: existsSync(file) })), terminal };
    assert(!terminal && metadataFiles.every(existsSync), 'WINDOW_METADATA_NOT_READY');
    state.startup = read(join(out, 'startup.json')); state.windowGeometry = read(join(out, 'geometry.json')); artifacts.push(join(out, 'startup.json'), join(out, 'geometry.json'));
    assert.equal(state.startup.parent, child.pid); assert.equal(state.startup.bootstrapPid, String(child.pid)); assert.equal(state.startup.flags, '--max-semi-space-size=4');
    const g = state.windowGeometry; assert.equal(g.status, 'MEASURED'); assert.equal(g.scaleFactor, 1); assert.equal(g.content.width, 2000); assert.equal(g.content.height, 1200);
    assert(g.content.x >= g.display.workArea.x && g.content.y >= g.display.workArea.y && g.content.x + g.content.width <= g.display.workArea.x + g.display.workArea.width && g.content.y + g.content.height <= g.display.workArea.y + g.display.workArea.height);
    await evaluate(`(()=>{window.__n08Tick=0;window.aiGameStudio.workspace.onRuntimeState(s=>{window.__n08Tick=s.tick;});const Native=window.AudioContext,live=new Set();let starts=0,stops=0;window.AudioContext=class extends Native{constructor(...a){super(...a);live.add(this);}async close(){await super.close();live.delete(this);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a);};s.stop=(...a)=>{stops++;return stop(...a);};return s;}};window.__n08Audio=()=>({starts,stops,contexts:[...live].map(c=>c.state),liveCursors:starts-stops});const style=document.createElement('style');style.textContent='.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px;flex:none}';document.head.append(style);})()`);
    await click('.main-menu button', '运行'); await click('.main-menu-popup button', 'Player 诊断');
    state.initial = await command('runtime.start', { ticks: 1, continuous: false });
    assert.deepEqual(state.initial.renderSnapshot.payload.drawables.filter(row => row.visible), []);
    await wait('document.querySelector("[data-game-ui]")?.dataset.gameUi==="ready"');
    await evaluate('(()=>{const b=document.querySelector(".runtime-preview-toggle");if(b&&b.getAttribute("aria-pressed")==="false")b.click();})()');
    await delay(500); state.beforeGeometry = await evaluate(geometry); checkGeometry(state.beforeGeometry);
    assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });
    await wait('window.__n08Audio().liveCursors===32&&window.__n08Audio().contexts.every(s=>s==="running")');
    const started = performance.now(); let captured = false;
    while (performance.now() - started < 180000 && !terminal) {
      const progress = await evaluate('(()=>{const r=window.__n08Draws.report();return{status:r.status,frames:r.frames.length,failure:r.failure,nativeTick:window.__n08Tick};})()'); state.progress = progress; saveState();
      assert.notEqual(progress.status, 'INVALID', JSON.stringify(progress));
      if (progress.frames >= 160 && !state.runningProcesses) { state.runningProcesses = snapshot(); assert(state.runningProcesses.nativeIdentities.some(r => r.args.includes('--host-schedule')), 'SCHEDULER_PROCESS_NOT_OBSERVED'); assert(state.runningProcesses.nativeIdentities.some(r => !r.args.includes('--host-schedule')), 'EXECUTION_PROCESS_NOT_OBSERVED'); }
      if (progress.status === 'CAPTURED' && progress.nativeTick >= 1320) { captured = true; break; } await delay(2000);
    }
    assert(captured, 'DRAW_CAPTURE_TIMEOUT'); state.draws = await evaluate('window.__n08Draws.report()'); state.runningGeometry = await evaluate(geometry); checkGeometry(state.runningGeometry); assert.equal(state.runningGeometry.audio.liveCursors, 32);
    state.finalPaused = await command('runtime.pause');
    assert.deepEqual(state.finalPaused.renderSnapshot.payload.drawables.filter(row => row.visible), []);
    const picture = await cdp.call('Page.captureScreenshot', { format: 'png' }); const picturePath = join(out, 'workbench.png'); writeFileSync(picturePath, Buffer.from(picture.data, 'base64')); artifacts.push(picturePath);
    await command('runtime.stop'); await wait('!document.querySelector("[data-game-ui]")&&window.__n08Audio().contexts.length===0');
    state.audioClosed = await evaluate('window.__n08Audio()'); assert.equal(state.audioClosed.liveCursors, 0); assert.equal(state.audioClosed.starts, state.audioClosed.stops);
    assert(existsSync(join(out, 'ledger.json'))); state.ledger = read(join(out, 'ledger.json')); artifacts.push(join(out, 'ledger.json')); assert.equal(state.ledger.finalCount, 1);
    state.measurement = measure(state); state.negativeControls = rejectCorruption();
    for (const [file, h] of Object.entries(p.projectHashes)) assert.equal(hashFile(file), h, file); state.sourcePreserved = true;
    await click('.main-menu button', '文件'); await click('.main-menu-popup button', '关闭项目'); await wait('!!document.querySelector(".start-shell")');
    await evaluate('void window.aiGameStudio.window.close();true').catch(() => {}); state.exit = await Promise.race([exitPromise, delay(15000).then(() => null)]); assert.deepEqual(state.exit, { code: 0, signal: null });
    const ownersPath = save('owned', [...owned.values()]); state.retirement = JSON.parse(execFileSync('python', [probe, 'retirement', ownersPath], { encoding: 'utf8', windowsHide: true, timeout: 15000 }));
    assert.deepEqual(state.retirement.alive, []); assert(!state.logOverflow); normal = true; state.status = 'PASS'; saveState();
    return { ...state.measurement, raw: rawPath, screenshot: picturePath, normalExit: true, observedOwners: owned.size, negativeControls: state.negativeControls };
  } catch (error) { state.status = 'FAIL'; state.error = String(error.stack ?? error); saveState(); throw error; }
  finally {
    if (!normal && cdp && !terminal) { try { await command('runtime.stop'); } catch { /* Preserve primary failure. */ } try { await evaluate('void window.aiGameStudio.window.close();true'); } catch { /* Child may already be closing. */ } }
    if (child && !terminal) { state.cleanupExit = await Promise.race([exitPromise, delay(15000).then(() => null)]); if (!terminal) { state.forcedCleanup = true; execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); state.cleanupExit = await exitPromise; } }
    cdp?.close(); saveState();
  }
} }], [process.argv[1], preparedPath, probe, 'scripts/engine/reference-machine.ts', 'docs/development/contracts/N08-STUDIO-WINDOW-CLOCK.json',
  'docs/development/contracts/N08-STUDIO-WINDOW-SURFACES.json', ...Object.keys(p.sourceHashes), ...Object.keys(p.artifactHashes), ...Object.keys(p.projectHashes)], () => artifacts);
console.log(JSON.stringify({ raw: rawPath, status: state.status, measurement: state.measurement, error: state.error }));
