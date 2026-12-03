import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { app, ipcMain, nativeImage } from 'electron';

const job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
assert.equal(job.identity, 'studio-observer-isolate/1');
const { out, root, appRoot } = job;
process.env.AIGAME_STUDIO_ROOT = appRoot; process.env.AIGAME_STUDIO_USER_DATA = out + '/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT = root; delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.commandLine.appendSwitch('remote-debugging-address', '127.0.0.1');
app.commandLine.appendSwitch('remote-debugging-port', '0');
const write = (name, value) => writeFileSync(out + '/' + name + '.json', JSON.stringify(value, null, 2));
const allowedPreflight = new Set(['void 0', 'null', '({unicode:"中文",number:17,flag:true,rows:[{},[],null],absent:undefined})', 'Promise.resolve({rows:[1,"ok"],state:"ready"})', 'Promise.reject(Error("N08_EXPECTED_EVALUATION_FAILURE"))']);
let win, worker, resourceRequests = 0, finishing = false, failed = false, busy = false, lastId = 0;
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) => handle(channel, channel === 'studio:workspace:native-audio-resource' ? function (...args) {
  resourceRequests++; return Reflect.apply(listener, this, args);
} : listener);
async function finish(code) {
  finishing = true;
  if (job.observerHandshake) {
    const deadline = performance.now() + 15000;
    while (!existsSync(out + '/observer-stopped.json') && performance.now() < deadline) await new Promise(r => setTimeout(r, 10));
    if (!existsSync(out + '/observer-stopped.json')) { write('observer-handshake-failure', { error: 'OBSERVER_STOP_TIMEOUT' }); code = 1; }
  }
  win?.destroy(); app.exit(code);
}
async function fatal(error) {
  if (failed || finishing) return;
  failed = true;
  write('observer-failure', { code: 'OBSERVER_ISOLATE_FAILED', message: String(error?.stack ?? error), replay: false });
  // Explicit stop through the ordinary renderer API; preserve failure even when cleanup succeeds.
  try {
    await Promise.race([
      win?.webContents.executeJavaScript('window.aiGameStudio.workspace.execute("runtime.stop",{})'),
      new Promise((_, reject) => setTimeout(() => reject(Error('OBSERVER_STOP_DEADLINE')), 5000)),
    ]);
  } catch (cleanup) { write('observer-cleanup-failure', { message: String(cleanup) }); }
  if (!existsSync(out + '/workbench-result.json')) write('workbench-result', { status: 'FAIL', cycles: 0, failure: 'OBSERVER_ISOLATE_FAILED' });
  await finish(1);
}
async function command(method, args) {
  switch (method) {
    case 'app-metrics': return app.getAppMetrics();
    case 'main-memory': return process.memoryUsage();
    case 'audio-count': return resourceRequests;
    case 'set-content-size': return win.setContentSize(...args);
    case 'get-zoom': return win.webContents.getZoomFactor();
    case 'set-zoom': return win.webContents.setZoomFactor(...args);
    case 'send-input': return win.webContents.sendInputEvent(...args);
    case 'insert-css': return win.webContents.insertCSS(...args);
    case 'capture-page': return (await win.webContents.capturePage(...args)).toPNG();
    case 'bitmap': return nativeImage.createFromBuffer(Buffer.from(args[0], 'base64')).toBitmap();
    case 'preflight-value': assert(allowedPreflight.has(args[0]), 'OBSERVER_PREFLIGHT_EXPRESSION'); return win.webContents.executeJavaScript(args[0]);
    case 'finish':
      assert(args[0] === 0 || args[0] === 1); write('observer-isolate-counters', args[1]); finishing = true;
      setImmediate(() => void finish(args[0])); return { accepted: true };
    default: throw Error('OBSERVER_UNKNOWN_METHOD:' + method);
  }
}
app.on('browser-window-created', (_event, window) => {
  assert(!win, 'OBSERVER_UNEXPECTED_WINDOW'); win = window;
  win.webContents.on('console-message', (_event, level, message) => {
    if (level >= 2 && worker) worker.postMessage({ kind: 'console', value: { level, message } });
  });
  win.webContents.once('did-finish-load', () => {
    win.showInactive();
    void (async () => {
      const deadline = performance.now() + 20000, portFile = app.getPath('userData') + '/DevToolsActivePort';
      while (!existsSync(portFile) && performance.now() < deadline) await new Promise(r => setTimeout(r, 25));
      assert(existsSync(portFile), 'OBSERVER_DEBUG_PORT_MISSING');
      const port = Number(readFileSync(portFile, 'utf8').split('\n')[0]); assert(Number.isInteger(port) && port > 0 && port <= 65535);
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      const matching = targets.filter(t => t.type === 'page' && t.url === win.webContents.getURL());
      assert.equal(matching.length, 1, 'OBSERVER_RENDERER_TARGET_IDENTITY');
      const rendererUrl = matching[0].webSocketDebuggerUrl;
      assert.equal(new URL(rendererUrl).hostname, '127.0.0.1');
      worker = new Worker(pathToFileURL(job.workerEntry), { workerData: { identity: job.identity, rendererUrl },
        resourceLimits: { maxYoungGenerationSizeMb: 8, maxOldGenerationSizeMb: 512, stackSizeMb: 4 } });
      write('observer-isolate-start', { pid: process.pid, resourceLimits: worker.resourceLimits, rendererTarget: matching[0].id, loopbackPort: port });
      worker.on('error', error => void fatal(error));
      worker.on('exit', code => { if (!finishing) void fatal(Error('OBSERVER_WORKER_EXIT:' + code)); });
      worker.on('message', message => {
        void (async () => {
          assert(!busy && message.kind === 'request' && message.id === lastId + 1, 'OBSERVER_MAIN_REQUEST_ORDER');
          assert(Buffer.byteLength(JSON.stringify(message)) <= 64 * 1024, 'OBSERVER_MAIN_REQUEST_CAPACITY');
          busy = true; lastId = message.id;
          let response;
          try { response = { kind: 'response', id: message.id, value: await command(message.method, message.args) }; }
          catch (error) { response = { kind: 'response', id: message.id, error: String(error?.stack ?? error) }; }
          assert(Buffer.byteLength(JSON.stringify(response)) <= 64 * 1024 * 1024, 'OBSERVER_MAIN_RESULT_CAPACITY');
          busy = false; worker.postMessage(response);
        })().catch(error => void fatal(error));
      });
    })().catch(error => void fatal(error));
  });
});
await import(pathToFileURL(appRoot + '/dist/electron/main/main.js').href);
