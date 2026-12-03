import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { app, ipcMain, nativeImage } from 'electron';
import { execFile } from 'node:child_process';

const { out, root, appRoot, dpi, repetition, processObserver } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = out + '/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor', '1');
const report = { status: 'FAIL', qualification: 'NOT_RUN', dpi, repetition, actions: [], inputs: [], gameplay: [], errors: [],
  scope: 'Ordinary complete Workbench semantic automation input to verified composed pixels. Release Runtime, explicit debug UI/kernel tools; not physical keyboard/photon or full R16.' };
let win, started = false, phase = 'startup';
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => handle(channel, async (event, ...args) => {
  const input = channel === 'studio:workspace:native-ui' && args[1] === 'runtime.ui.input';
  const game = channel === 'studio:workspace:runtime-input';
  if (!input && !game) return listener(event, ...args);
  const row = { phase, args, startedAt: performance.now() };
  (input ? report.inputs : report.gameplay).push(row);
  const reply = await listener(event, ...args);
  row.reply = reply; row.completedAt = performance.now();
  return reply;
});
const js = code => win.webContents.executeJavaScript(code);
const wait = async (code, timeout = 15000) => {
  const until = performance.now() + timeout;
  while (performance.now() < until) {
    const value = await js(code);
    if (value) return value;
    await new Promise(r => setTimeout(r, 2));
  }
  throw Error('OBSERVATION_TIMEOUT: ' + code);
};
const frame = () => js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const state = () => js(`(()=>{const s=document.querySelector('[data-game-ui]'),r=document.querySelector('[data-ui-id=row-000]'),b=s?.getBoundingClientRect();return{ready:s?.dataset.gameUi,text:r?.getAttribute('aria-label'),nodes:document.querySelectorAll('[data-ui-id]').length,dpi:devicePixelRatio,viewport:b?[b.width,b.height]:null,tick:window.inputRuntimeTick,focus:document.querySelector('[data-ui-focused]')?.dataset.uiId??null,audio:window.inputAudio(),errors:[...document.querySelectorAll('[role=alert],.native-game-ui-status')].map(e=>e.textContent)}})()`);
const toolbar = async title => {
  const p = await js(`(()=>{const e=document.querySelector('.titlebar-run button[title="${title}"]');if(!e||e.disabled)throw Error('Missing toolbar action');const r=e.getBoundingClientRect();return{x:(r.x+r.width/2),y:(r.y+r.height/2)}})()`);
  for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: Math.round(p.x * dpi), y: Math.round(p.y * dpi), button: 'left', clickCount: 1 });
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const write = (name, value) => writeFileSync(out + '/' + name, JSON.stringify(value, null, 2));
const screenshot = async (clip, name) => {
  const startedAt = performance.now();
  const image = await win.webContents.capturePage(clip);
  const completedAt = performance.now();
  const bytes = image.toBitmap(), png = image.toPNG();
  const size = image.getSize(); assert.equal(size.width, clip.width); assert.equal(size.height, clip.height);
  const sample = { startedAt, completedAt, ...size, sha256: hash(bytes), clip };
  if (name) { writeFileSync(out + '/' + name + '.png', png); sample.png = out + '/' + name + '.png'; }
  return { sample, bytes, png };
};
const settle = async () => { const before = await js('window.inputRuntimeTick'); await wait('window.inputRuntimeTick>=' + (before + 4)); await frame(); };
const inputs = id => report.inputs.filter(r => r.phase === id);
const tree = async birth => {
  report.treeAttempts ??= [];
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await new Promise(resolve => execFile('python', ['-X', 'utf8', processObserver, String(process.pid), ...(birth ? [birth] : [])],
      { windowsHide: true, encoding: 'utf8', timeout: 15000 }, (error, stdout, stderr) => resolve({ error: error?.message ?? null, stdout, stderr })));
    report.treeAttempts.push({ phase, attempt, ...result });
    if (!result.error) { const value = JSON.parse(result.stdout); assert.equal(value.status, 'MEASURED'); return value; }
    if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw Error('OWNED_PROCESS_TREE_UNAVAILABLE_AFTER_THREE_RECORDED_ATTEMPTS');
};
const verify = id => {
  const rows = inputs(id); assert.equal(rows.length, 2, JSON.stringify(rows));
  assert(rows.every(r => r.reply?.ok && r.reply.value.routed?.consumed), JSON.stringify(rows));
  assert.equal(rows[0].reply.value.routed.activated, null);
  assert.equal(rows[1].reply.value.routed.activated, 'row-000');
  assert(['pointer_up', 'key_up'].includes(rows[1].args[2].event.type));
  assert.equal(report.gameplay.length, 0, 'CONSUMED_INPUT_LEAKED_TO_GAMEPLAY');
  return rows;
};
async function probe() {
  if (started) return; started = true;
  try {
    await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
    win.webContents.setZoomFactor(dpi); win.setContentSize(Math.round(2000 * dpi), Math.round(1600 * dpi));
    await wait('devicePixelRatio===' + dpi);
    await win.webContents.insertCSS('.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px}');
    await js(`(()=>{window.inputRuntimeTick=-1;window.inputRuntimeUnsubscribe=window.aiGameStudio.workspace.onRuntimeState(s=>{window.inputRuntimeTick=s.tick;});const Native=window.AudioContext,live=new Set();let starts=0,stops=0,decodes=0;window.AudioContext=class extends Native{constructor(...a){super(...a);live.add(this);}async close(){await super.close();live.delete(this);}createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...a)=>{starts++;return start(...a)};s.stop=(...a)=>{stops++;return stop(...a)};return s;}};const decode=OfflineAudioContext.prototype.decodeAudioData;OfflineAudioContext.prototype.decodeAudioData=function(...a){decodes++;return decode.apply(this,a)};window.inputAudio=()=>({starts,stops,decodes,contexts:[...live].map(c=>({state:c.state,rate:c.sampleRate})),liveCursors:starts-stops});})()`);
    if (!win.webContents.debugger.isAttached()) win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await toolbar('运行游戏');
    await wait("document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'&&window.inputRuntimeTick>=120&&window.inputAudio().liveCursors===32");
    const initial = await state(); report.initial = initial;
    assert.equal(initial.dpi, dpi); assert.deepEqual(initial.viewport, [1280, 720]); assert.equal(initial.nodes, 24);
    assert.equal(initial.text, '触发0'); assert.deepEqual(initial.errors, []);
    assert.equal(initial.audio.starts, 32); assert.equal(initial.audio.decodes, 4); assert.equal(initial.audio.contexts.length, 1);
    report.liveTree = await tree();
    const textStyle = JSON.parse(readFileSync(root + '/ui/main.ui.json', 'utf8')).nodes.find(n => n.id === 'row-000').text_style;
    assert.equal(textStyle.align, 'left');
    report.fontMetrics = await js(`(()=>{const faces=[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned'));if(faces.length!==1||faces[0].status!=='loaded')throw Error('PINNED_FACE_NOT_READY');const c=new OffscreenCanvas(1,1),ctx=c.getContext('2d');ctx.font='100px "'+faces[0].family+'"';const m=ctx.measureText('国Ag'),normalization=100/(m.fontBoundingBoxAscent+m.fontBoundingBoxDescent);ctx.font=(${textStyle.size}*normalization*devicePixelRatio)+'px "'+faces[0].family+'"';ctx.fontKerning='normal';const prefix=[... '触发'].map(s=>ctx.measureText(s).width),digitLeft=[...'0123456789'].map(s=>ctx.measureText(s).actualBoundingBoxLeft);c.width=0;c.height=0;return{family:faces[0].family,size:${textStyle.size},normalization,ascent:m.fontBoundingBoxAscent,descent:m.fontBoundingBoxDescent,prefix,digitLeft,dpi:devicePixelRatio};})()`);
    const prefixWidth = report.fontMetrics.prefix.reduce((a, b) => a + b, 0);
    assert(prefixWidth / dpi >= 16 && prefixWidth / dpi <= 32);
    report.digitStartColumn = Math.floor(prefixWidth - Math.max(...report.fontMetrics.digitLeft.map(v => Math.ceil(v))) - 1);
    const geometry = await js("(()=>{const r=document.querySelector('[data-ui-id=row-000]').getBoundingClientRect(),s=document.querySelector('[data-game-ui]').getBoundingClientRect();return{row:{x:r.x,y:r.y,width:r.width,height:r.height},surface:{x:s.x,y:s.y}}})()");
    report.geometry = geometry;
    const clip = { x: Math.round(geometry.row.x * dpi), y: Math.round(geometry.row.y * dpi), width: Math.round(128 * dpi), height: Math.round(24 * dpi) };
    const panel = { x: Math.round((geometry.surface.x + 40) * dpi), y: Math.round((geometry.surface.y + 40) * dpi), width: Math.round(640 * dpi), height: Math.round(580 * dpi) };
    const point = { x: Math.round((geometry.surface.x + 600) * dpi), y: Math.round((geometry.surface.y + 116) * dpi) };
    const send = kind => {
      if (kind === 'pointer') for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, ...point, button: 'left', clickCount: 1 });
      else for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: kind === 'enter' ? 'Enter' : 'Space' });
    };
    phase = 'setup'; send('pointer'); await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')==='触发1'");
    await settle(); verify('setup');
    let baseline = await screenshot(clip, 'baseline'); await settle();
    assert.deepEqual(baseline.bytes, (await screenshot(clip)).bytes);
    const cdp = Buffer.from((await win.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false, clip: { ...clip, scale: 1 } })).data, 'base64');
    assert.deepEqual(baseline.bytes, nativeImage.createFromBuffer(cdp).toBitmap(), 'CAPTURE_METHOD_PIXEL_MISMATCH');
    writeFileSync(out + '/baseline-cdp.png', cdp); report.baselineComparison = { ...baseline.sample, png: out + '/baseline-cdp.png' };
    report.baseline = baseline.sample;
    report.initialPanel = (await screenshot(panel, 'initial-panel')).sample;
    for (let index = 0; index < 20; index++) {
      phase = 'action-' + (index + 1);
      const kind = ['pointer', 'enter', 'space'][index % 3], expectedText = '触发' + (index + 2);
      const before = await state(); assert.equal(before.audio.starts, 32); assert.equal(before.audio.stops, 0); assert.equal(before.audio.decodes, 4);
      const row = { id: index + 1, phase, kind, expectedText, before, previousBgraSha256: hash(baseline.bytes), attempts: [] };
      report.actions.push(row);
      row.startedAt = performance.now(); send(kind);
      await wait("document.querySelector('[data-ui-id=row-000]')?.getAttribute('aria-label')===" + JSON.stringify(expectedText), 2000);
      let accepted;
      while (performance.now() - row.startedAt < 2000) {
        const observed = await screenshot(clip), changes = [], columns = new Set();
        for (let p = 0; p < observed.bytes.length / 4; p++) if (!observed.bytes.subarray(p * 4, p * 4 + 4).equals(baseline.bytes.subarray(p * 4, p * 4 + 4))) { changes.push(p); columns.add(p % clip.width); }
        observed.sample.changedPixels = changes.length; observed.sample.changedColumns = [...columns].sort((a, b) => a - b);
        observed.sample.png = out + '/' + phase + '-attempt-' + row.attempts.length + '.png'; writeFileSync(observed.sample.png, observed.png); row.attempts.push(observed.sample);
        if (changes.length < 4) { await frame(); continue; }
        assert([...columns].every(x => x >= report.digitStartColumn && x < clip.width - Math.round(8 * dpi)), 'NON_DIGIT_OR_BACKGROUND_CHANGE');
        row.acceptedCapture = observed.sample; row.upperBoundMs = observed.sample.completedAt - row.startedAt;
        row.acceptedPng = out + '/' + phase + '.png'; writeFileSync(row.acceptedPng, observed.png); accepted = observed; break;
      }
      assert(accepted, 'COMPOSED_PIXEL_CHANGE_TIMEOUT');
      await settle(); const stable = await screenshot(clip, 'stable-' + (index + 1));
      row.stableCapture = stable.sample; assert.deepEqual(accepted.bytes, stable.bytes, 'ACCEPTED_PIXELS_DIFFER_FROM_STABLE_TARGET');
      row.after = await state(); assert.equal(row.after.text, expectedText); assert.deepEqual(row.after.errors, []);
      assert(row.after.tick >= row.before.tick + 4); row.inputs = verify(phase); baseline = stable;
    }
    report.finalPanel = (await screenshot(panel, 'final-panel')).sample;
    report.final = await state(); assert.equal(report.final.text, '触发21');
    report.p95UpperBoundMs = report.actions.map(a => a.upperBoundMs).sort((a, b) => a - b)[18];
    phase = 'close'; await toolbar('停止');
    await wait("!document.querySelector('[data-game-ui]')&&window.inputAudio().contexts.length===0&&window.inputAudio().liveCursors===0&&[...document.fonts].filter(f=>f.family.startsWith('NativeUiPinned')).length===0");
    report.retiredAudio = await js('window.inputAudio()');
    assert.deepEqual(report.retiredAudio, { starts: 32, stops: 32, decodes: 4, contexts: [], liveCursors: 0 });
    const closed = await js(`window.aiGameStudio.workspace.nativeUi(${JSON.stringify(root)},'runtime.ui.current',{})`);
    assert(closed.ok && closed.value === null); report.closed = closed;
    report.closedTree = await tree(report.liveTree.rootBirth);
    const native = report.liveTree.processes.filter(p => /^(game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name));
    assert(native.length >= 2);
    for (const p of native) assert(!report.closedTree.processes.some(q => p.pid === q.pid && p.birthFileTime100ns === q.birthFileTime100ns));
    assert.equal(report.gameplay.length, 0);
    assert(report.p95UpperBoundMs <= 100, 'INPUT_COMPOSED_PIXEL_UPPER_BOUND_NOT_PROVEN_WITHIN100MS');
    report.status = 'PASS';
  } catch (error) {
    report.failure = String(error.stack ?? error);
    report.failureState = await state().catch(e => String(e));
  } finally {
    phase = 'cleanup';
    await js("window.aiGameStudio.workspace.execute('runtime.stop',{})").catch(e => report.errors.push(String(e)));
    report.versions = process.versions;
    write('result.json', report);
    win?.destroy(); app.exit(report.status === 'PASS' ? 0 : 1);
  }
}
app.on('browser-window-created', (_event, window) => {
  win = window;
  win.webContents.once('did-finish-load', () => { win.showInactive(); void probe(); });
});
await import(pathToFileURL(appRoot + '/dist/electron/main/main.js').href);
