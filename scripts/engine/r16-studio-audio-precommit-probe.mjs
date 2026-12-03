import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { installNativePrecommitObserver } from './r16-native-precommit-observer.mjs';

const { out, root, appRoot, observer, bridgeScript } = JSON.parse(
  readFileSync(process.argv[2], 'utf8'),
);
const nativeObserver = installNativePrecommitObserver(root);
process.env.AIGAME_STUDIO_ROOT = appRoot;
process.env.AIGAME_STUDIO_USER_DATA = out + '/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root;
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const write = (name, value) =>
  writeFileSync(out + '/' + name + '.json', JSON.stringify(value, null, 2));
const delay = (ms) => new Promise((yes) => setTimeout(yes, ms));
const clock = () => {
  const before = Date.now();
  return {
    unixBeforeNs: String(BigInt(before) * 1000000n),
    unixAfterNs: String(BigInt(before + 1) * 1000000n),
    kind: 'single-Date.now-sample-1ms-quantization',
  };
};
let win,
  started = false,
  capture,
  bridge;
const report = {
  status: 'FAIL',
  qualification: 'NOT_RUN',
  scope:
    'Ordinary Studio frozen SDK journey capture; publication observation is not authoritative commit timing.',
  clockBridges: [],
  consoleErrors: [],
  errors: [],
};
const js = (code) => win.webContents.executeJavaScript(code);
async function wait(code) {
  const deadline = Date.now() + 25000;
  do {
    const value = await js(code);
    if (value) return value;
    await delay(10);
  } while (Date.now() < deadline);
  throw Error('Timed out: ' + code);
}
async function click(selector) {
  const point = await js(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Control unavailable');const r=e.getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`,
  );
  for (const type of ['mouseDown', 'mouseUp'])
    win.webContents.sendInputEvent({
      type,
      ...point,
      button: 'left',
      clickCount: 1,
    });
}
function child(executable, args, name) {
  const process = spawn(executable, args, {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rows = [],
    pending = [];
  let stdout = '',
    stderr = '',
    failure;
  process.stdout.on('data', (x) => {
    stdout += x;
  });
  process.stderr.on('data', (x) => {
    stderr += x;
  });
  process.on('error', (e) => {
    failure = String(e);
  });
  createInterface({ input: process.stdout }).on('line', (line) => {
    try {
      const row = JSON.parse(line);
      const waiting = pending.shift();
      if (waiting) waiting(row);
      else rows.push(row);
    } catch (e) {
      failure = String(e);
    }
  });
  const ended = new Promise((yes) => process.once('close', yes));
  return {
    process,
    rows,
    async read() {
      assert(!failure, failure);
      if (rows.length) return rows.shift();
      let timer;
      try {
        return await new Promise((yes, no) => {
          timer = setTimeout(() => no(Error(name + ' reply timeout')), 10000);
          pending.push(yes);
        });
      } finally {
        clearTimeout(timer);
      }
    },
    async close(command) {
      if (process.exitCode === null) process.stdin.end(command);
      const timer = setTimeout(() => process.kill(), 8000);
      const code = await ended.finally(() => clearTimeout(timer));
      write(name + '-process', {
        command: [executable, ...args],
        code,
        stdout,
        stderr,
        failure,
      });
      assert.equal(code, 0, stderr);
      assert(!failure, failure);
    },
  };
}
async function observerRequest(op) {
  capture.process.stdin.write(JSON.stringify({ op }) + '\n');
  const row = await capture.read();
  assert.equal(row.op, op);
  return row;
}
async function probe() {
  if (started) return;
  started = true;
  try {
    await wait(
      '!!document.querySelector(\'.titlebar-run button[title="运行游戏"]\')',
    );
    await js(`(()=>{
      const events=[],publications=[],contexts=[],actions=new Set([1,61,121,181,241,301,361,421,481,511,541,601,661]);
      let starts=0,stops=0,decodes=0,lastTick=0,overflow=false;
      // One clock sample defines its quantization interval. A second Date.now
      // call measures later code execution, not this event's timestamp.
      const now=()=>{const a=Date.now();return{unixBeforeNs:String(BigInt(a)*1000000n),unixAfterNs:String(BigInt(a+1)*1000000n),kind:'single-Date.now-sample-1ms-quantization'}};
      const event=(row)=>{if(events.length>=1024){overflow=true;return;}events.push({...row,clockBridge:now(),observedTick:lastTick})};
      const Native=AudioContext;
      window.AudioContext=class extends Native{
        constructor(...args){super(...args);contexts.push(this);event({op:'context-create'});}
        async close(){event({op:'context-close-begin'});await super.close();event({op:'context-closed'});}
        createBufferSource(){const s=super.createBufferSource(),start=s.start.bind(s),stop=s.stop.bind(s);s.start=(...args)=>{starts++;event({op:'start',args,contextTime:this.currentTime,frames:s.buffer?.length,rate:s.buffer?.sampleRate});return start(...args)};s.stop=(...args)=>{stops++;event({op:'stop',args});return stop(...args)};return s;}
      };
      const decode=OfflineAudioContext.prototype.decodeAudioData;
      OfflineAudioContext.prototype.decodeAudioData=function(...args){decodes++;return decode.apply(this,args)};
      const unsubscribe=window.aiGameStudio.workspace.onRuntimePublication(p=>{
        const s=p.runtime;
        if(s.status==='running'&&Number.isInteger(s.tick)&&s.tick>lastTick){
          lastTick=s.tick;if(publications.length>=1000){overflow=true;return;}
          publications.push({stage:'publication-observed',tick:s.tick,session:s.sessionId,generation:s.generation,clockBridge:now(),audio:actions.has(s.tick)?p.audio:undefined});
        }
      });
      window.__journey={inspect:()=>({starts,stops,decodes,lastTick,overflow,contexts:contexts.map(c=>({state:c.state,rate:c.sampleRate})),events,publications,device:document.querySelector('.studio-audio-panel')?.textContent,ui:document.querySelector('[data-game-ui]')?.dataset.gameUi}),unsubscribe};
    })()`);
    bridge = child('python', [bridgeScript], 'clock-bridge');
    report.clockBridges.push(await bridge.read());
    mkdirSync(out + '/loopback');
    capture = child(observer, [out + '/loopback'], 'observer');
    report.observerReady = await capture.read();
    assert.equal(
      report.observerReady.discontinuityFlags,
      'RAW_WASAPI_GETBUFFER',
    );
    assert.equal(report.observerReady.endpointCount, 1);
    await delay(250);
    report.captureStart = await observerRequest('start');
    await delay(550);
    report.launchClock = clock();
    await click('.titlebar-run button[title="运行游戏"]');
    await wait('window.__journey.inspect().starts===32');
    await wait(
      "document.querySelector('[data-game-ui]')?.dataset.gameUi==='ready'",
    );
    await click('.studio-audio-trigger');
    await wait(
      "document.querySelector('.studio-audio-status')?.textContent==='输出已就绪'",
    );
    const ready = await js('window.__journey.inspect()');
    assert(ready.device.includes(report.observerReady.endpoint));
    assert.equal(ready.decodes, 4);
    writeFileSync(
      out + '/workbench-ready.png',
      (await win.webContents.capturePage()).toPNG(),
    );
    await wait('window.__journey.inspect().lastTick>=700');
    report.beforeStop = await js('window.__journey.inspect()');
    report.closeClock = clock();
    await click('.titlebar-run button[title="停止"]');
    await wait(
      "window.__journey.inspect().contexts.every(c=>c.state==='closed')",
    );
    await delay(550);
    report.captureStop = await observerRequest('stop');
    report.final = await js('window.__journey.inspect()');
    report.lastTick = report.final.lastTick;
    assert(!report.final.overflow);
    assert.equal(report.final.decodes, 4);
    assert.equal(report.final.contexts.length, 1);
    assert.equal(report.final.starts, 96);
    assert.equal(report.final.stops, 96);
    report.status = 'CAPTURED_NOT_QUALIFIED';
  } catch (error) {
    report.error = String(error.stack ?? error);
    report.failureState = await js('window.__journey?.inspect()').catch(String);
    writeFileSync(
      out + '/failed.png',
      (await win.webContents.capturePage()).toPNG(),
    );
  } finally {
    await js(`window.aiGameStudio.workspace.execute('runtime.stop',{})`).catch(
      (e) => report.errors.push(String(e)),
    );
    if (capture)
      await capture.close('').catch((e) => report.errors.push(String(e)));
    if (bridge) {
      await bridge.close('stop\n').catch((e) => report.errors.push(String(e)));
      report.clockBridges.push(...bridge.rows);
    }
    await js('(()=>{window.__journey?.unsubscribe();return null})()').catch((e) =>
      report.errors.push(String(e)),
    );
    if (report.errors.length || report.consoleErrors.some((e) => e.level >= 3))
      report.status = 'FAIL';
    report.versions = process.versions;
    report.fullWorkbench = true;
    report.physicalOsInput = false;
    write('native-precommit', nativeObserver.reports);
    nativeObserver.restore();
    write('result', report);
    win?.destroy();
    app.exit(report.status === 'CAPTURED_NOT_QUALIFIED' ? 0 : 1);
  }
}
app.on('browser-window-created', (_event, window) => {
  win = window;
  window.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2) report.consoleErrors.push({ level, message });
  });
  window.webContents.once('did-finish-load', () => {
    window.showInactive();
    void probe();
  });
});
await import(pathToFileURL(appRoot + '/dist/electron/main/main.js').href);
