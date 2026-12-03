/** Persistent manual-inspection preview; never used as acceptance evidence. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const preparedPath = resolve(process.argv[2]), out = resolve(process.argv[3]);
const p = JSON.parse(readFileSync(preparedPath, 'utf8'));
assert.equal(p.identity, 'n08-studio-engine-profile-prepared/1');
for (const [file, hash] of Object.entries({ ...p.sourceHashes, ...p.artifactHashes, ...p.projectHashes })) assert.equal(hashFile(file), hash, file);
mkdirSync(out, { recursive: true });
const state = { status: 'STARTING', qualification: 'NOT_RUN', purpose: 'Manual observation of recurrent whole-window flicker', prepared: preparedPath };
const save = () => writeFileSync(join(out, 'preview.json'), JSON.stringify(state, null, 2));
save();
const entry = join(out, 'preview-main.mjs');
writeFileSync(entry, `import {app} from 'electron';
app.on('browser-window-created',(_e,w)=>{
 // Manual preview can be selected by the user; it must not activate itself.
 w.once('ready-to-show',()=>{w.setFocusable(true);w.setTitle('Studio - Shell flicker verification - synchronized');});
 w.on('page-title-updated',e=>e.preventDefault());
});await import(${JSON.stringify(pathToFileURL(p.entry).href)});`);
const server = createServer(); await new Promise(yes => server.listen(0, '127.0.0.1', yes));
const port = server.address().port; await new Promise(yes => server.close(yes));
const env = { ...process.env, NODE_OPTIONS: '', AIGAME_STUDIO_ROOT: p.app, AIGAME_STUDIO_USER_DATA: join(out, 'profile'), AIGAME_COMPUTE_SERVICE_DIRECTORY: join(out, 'compute'), AIGAME_STUDIO_UI2_GATE_PROJECT: p.project, N08_WINDOW_OUTPUT: out };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(p.bootstrap, ['--development', p.electron, entry, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=' + port], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
state.bootstrapPid = child.pid; state.port = port; save();
for (const [name, stream] of [['stdout', child.stdout], ['stderr', child.stderr]]) stream.on('data', b => appendFileSync(join(out, name + '.log'), b));
let terminal = false, ws, autoPause;
const exited = new Promise((yes, no) => { child.once('error', no); child.once('exit', (code, signal) => { terminal = true; yes({ code, signal }); }); });
const delay = ms => new Promise(yes => setTimeout(yes, ms));
let id = 0; const pending = new Map();
function call(method, params = {}) {
  return new Promise((yes, no) => {
    const next = ++id, timer = setTimeout(() => { pending.delete(next); no(Error('PREVIEW_CDP_TIMEOUT:' + method)); }, 20000);
    pending.set(next, { yes, no, timer }); ws.send(JSON.stringify({ id: next, method, params }));
  });
}
async function evaluate(expression) { const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); assert(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value; }
async function wait(expression) { for (let i = 0; i < 300 && !terminal; i++) { if (await evaluate(expression)) return; await delay(200); } throw Error('PREVIEW_NOT_READY:' + expression); }
async function command(name, args = {}) { const r = await evaluate('window.aiGameStudio.workspace.execute(' + JSON.stringify(name) + ',' + JSON.stringify(args) + ')'); assert(r.ok, JSON.stringify(r.error)); return r.value.data; }
try {
  let target;
  for (let i = 0; i < 300 && !terminal; i++) { try { target = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(t => t.type === 'page' && t.url.startsWith('file:')); if (target) break; } catch {} await delay(200); }
  assert(target); state.target = target.webSocketDebuggerUrl; save();
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((yes, no) => { ws.addEventListener('open', yes, { once: true }); ws.addEventListener('error', no, { once: true }); });
  ws.addEventListener('message', event => { const r = JSON.parse(event.data), job = pending.get(r.id); if (!job) return; pending.delete(r.id); clearTimeout(job.timer); if (r.error) job.no(Error(JSON.stringify(r.error))); else job.yes(r.result); });
  await wait('!!document.querySelector(".main-menu")');
  await evaluate(`(()=>{const style=document.createElement('style');style.textContent='.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px;flex:none}';document.head.append(style);const button=[...document.querySelectorAll('.main-menu button')].find(b=>b.textContent.trim()==='运行');button.click();})()`);
  await wait('!![...document.querySelectorAll(".main-menu-popup button")].find(b=>b.textContent.trim()==="Player 诊断")');
  await evaluate('[...document.querySelectorAll(".main-menu-popup button")].find(b=>b.textContent.trim()==="Player 诊断").click()');
  await command('runtime.start', { ticks: 1, continuous: false, seed: p.profile.seed, recordInputs: false });
  await evaluate('(()=>{const b=document.querySelector(".runtime-preview-toggle");if(b&&b.getAttribute("aria-pressed")==="false")b.click();})()');
  await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick==="1"');
  state.context = await evaluate('document.querySelector(".game-runtime-editor .engine-viewport-webgl").getContext("webgl2").getContextAttributes()');
  assert.equal(state.context.desynchronized, false);
  await command('runtime.resume', { continuous: true });
  await delay(1000);
  state.runtime = await evaluate('({status:window.__n08RuntimeStatus,tick:window.__n08Tick})');
  assert.equal(state.runtime.status, 'running');
  state.status = 'OPEN_FOR_MANUAL_OBSERVATION'; state.autoPauseAt = new Date(Date.now() + 300000).toISOString(); save();
  autoPause = setTimeout(async () => { try { await command('runtime.pause'); state.status = 'OPEN_PAUSED_AFTER_FIVE_MINUTES'; save(); } catch (e) { state.pauseError = String(e); save(); } }, 300000);
  state.exit = await exited; state.status = 'CLOSED'; save();
} catch (e) {
  state.error = String(e.stack ?? e); state.status = 'PREVIEW_FAILED'; save();
  if (ws?.readyState === WebSocket.OPEN && !terminal) { try { await command('runtime.stop'); await evaluate('void window.aiGameStudio.window.close();true'); } catch {} }
  process.exitCode = 1;
} finally {
  clearTimeout(autoPause); ws?.close();
  for (const job of pending.values()) { clearTimeout(job.timer); job.no(Error('PREVIEW_CLOSED')); }
  pending.clear();
}
