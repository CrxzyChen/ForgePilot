import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';

const cfg = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const write = (name, data) => writeFileSync(`${cfg.out}/${name}.json`, JSON.stringify(data, null, 2));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
process.env.AIGAME_STUDIO_ROOT = cfg.appRoot;
process.env.AIGAME_STUDIO_USER_DATA = `${cfg.out}/user-data`;
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = cfg.project;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor', '1');
let win, started = false;
const consoleErrors = [];
const js = code => win.webContents.executeJavaScript(code);
const wait = async code => {
  for (let i = 0; i < 800; i++) {
    const value = await js(code);
    if (value) return value;
    await sleep(25);
  }
  throw Error(`COLD_START_TIMEOUT:${code}`);
};
const click = async selector => {
  const point = await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)throw Error('MISSING_CONTROL');const r=e.getBoundingClientRect();return{x:(r.x+r.width/2),y:(r.y+r.height/2)}})()`);
  const zoom = win.webContents.getZoomFactor();
  point.x = Math.round(point.x * zoom); point.y = Math.round(point.y * zoom);
  win.webContents.sendInputEvent({ type: 'mouseDown', ...point, button: 'left', clickCount: 1 });
  win.webContents.sendInputEvent({ type: 'mouseUp', ...point, button: 'left', clickCount: 1 });
};
const capture = async (selector, name) => {
  const rect = await js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}})()`);
  const z = win.webContents.getZoomFactor();
  const clip = Object.fromEntries(Object.entries(rect).map(([key, value]) => [key, Math.round(value * z)]));
  const reply = await win.webContents.debugger.sendCommand('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: false, clip: { ...clip, scale: 1 },
  });
  const bytes = Buffer.from(reply.data, 'base64');
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [clip.width, clip.height]);
  writeFileSync(`${cfg.out}/${name}.png`, bytes);
  return { rect, clip, bytes: bytes.length };
};

async function probe() {
  if (started) return;
  started = true;
  let failure = null, details = null;
  try {
    await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
    await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
    win.webContents.setZoomFactor(cfg.dpi);
    win.setContentSize(Math.round(2000 * cfg.dpi), Math.round(1600 * cfg.dpi));
    await wait(`devicePixelRatio===${cfg.dpi}`);
    await js(`(()=>{const Native=window.AudioContext,live=new Map();let id=0,starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...args){super(...args);this.measureId=++id;live.set(this.measureId,this);}async close(){await super.close();live.delete(this.measureId);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...args)=>{starts++;return start(...args)};s.stop=(...args)=>{stops++;return stop(...args)};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...args){decodes++;return decode.apply(this,args)};window.coldAudio=()=>({starts,stops,decodes,liveCursors:starts-stops,contexts:[...live.values()].map(c=>({state:c.state,rate:c.sampleRate}))});})()`);
    await js("window.coldRuntime=null;window.coldUnsubscribe=window.aiGameStudio.workspace.onRuntimeState(s=>{window.coldRuntime={tick:s.tick,status:s.status}});void 0");
    assert.equal(await js("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length"), 0);
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
    const runAt = performance.now();
    await click('.titlebar-run button[title="运行游戏"]');
    await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'");
    await wait('window.coldAudio().liveCursors===32');
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const live = await js(`(()=>{const r=document.querySelector('[data-game-ui]').getBoundingClientRect();return{ready:document.querySelector('[data-game-ui]').dataset.gameUi,nodes:document.querySelectorAll('[data-ui-id]').length,viewport:[r.width,r.height],dpi:devicePixelRatio,fontOwners:[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length,audio:window.coldAudio(),runtime:window.coldRuntime,errors:[...document.querySelectorAll('[role="alert"],.native-game-ui-status')].map(e=>e.textContent)}})()`);
    assert.equal(live.nodes, 24); assert.deepEqual(live.viewport, [1280, 720]);
    assert.equal(live.dpi, cfg.dpi); assert.equal(live.fontOwners, 1); assert.deepEqual(live.errors, []);
    assert.equal(live.audio.contexts.length, 1); assert.equal(live.audio.contexts[0].state, 'running');
    assert.equal(live.audio.decodes, 4); assert.equal(live.audio.starts, 32); assert.equal(live.audio.stops, 0);
    assert(Number.isInteger(live.runtime.tick) && live.runtime.tick > 0);
    const first = await capture('[data-game-ui]', 'first-view');
    const composedReadyMs = performance.now() - runAt;
    await click('.titlebar-run button[title="暂停"]');
    await wait("document.querySelector('.game-runtime-editor header [data-status]')?.textContent==='paused'");
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const staticRow = await capture('[data-ui-id="row-001"]', 'static-row');
    const stopAt = performance.now();
    await click('.titlebar-run button[title="停止"]');
    await wait("!document.querySelector('[data-game-ui]')");
    await wait("[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");
    await wait('window.coldAudio().contexts.length===0&&window.coldAudio().liveCursors===0');
    const closeMs = performance.now() - stopAt;
    const closed = await js('window.coldAudio()');
    assert.equal(closed.starts, 32); assert.equal(closed.stops, 32); assert.equal(closed.decodes, 4);
    const current = await js(`window.aiGameStudio.workspace.nativeUi(${JSON.stringify(cfg.project)},'runtime.ui.current',{})`);
    assert.equal(current.ok, true); assert.equal(current.value, null);
    details = { live, closed, first, staticRow, composedReadyMs, closeMs, consoleErrors };
    assert(composedReadyMs <= 5000, `COLD_READY_BUDGET:${composedReadyMs}`);
    assert(closeMs <= 2000, `CLOSE_BUDGET:${closeMs}`);
    assert.equal(consoleErrors.filter(e => e.level >= 3).length, 0);
  } catch (error) {
    failure = String(error.stack ?? error);
  } finally {
    write('probe-result', { status: failure ? 'FAIL' : 'PASS', failure, details, dpi: cfg.dpi,
      versions: process.versions, qualification: 'NOT_RUN' });
    for (let i = 0; i < 1200 && !existsSync(`${cfg.out}/observer-stopped.json`); i++) await sleep(25);
    if (!existsSync(`${cfg.out}/observer-stopped.json`)) failure ??= 'OBSERVER_STOP_TIMEOUT';
    win?.destroy(); app.exit(failure ? 1 : 0);
  }
}
app.on('browser-window-created', (_event, window) => {
  win = window;
  win.webContents.on('console-message', (_event, level, message) => { if (level >= 2) consoleErrors.push({ level, message }); });
  win.webContents.once('did-finish-load', () => { win.showInactive(); void probe(); });
});
await import(pathToFileURL(`${cfg.appRoot}/dist/electron/main/main.js`).href);
