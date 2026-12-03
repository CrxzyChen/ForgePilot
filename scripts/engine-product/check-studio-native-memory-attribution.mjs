import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runEngineGate } from '../engine/evidence.ts';
import { startStudioNativeMemoryAttribution } from './studio-native-memory-attribution.mjs';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-native-memory-preflight-'));
const helper = resolve('scripts/engine-product/studio-native-memory-attribution.mjs');
const electron = createRequire(import.meta.url)('electron'), entry = join(out, 'main.mjs');
writeFileSync(entry, `import assert from 'node:assert/strict';
import {app,BrowserWindow} from 'electron';
import {startStudioNativeMemoryAttribution} from ${JSON.stringify(pathToFileURL(helper).href)};
app.whenReady().then(async()=>{let win;
try {
 win=new BrowserWindow({show:false,width:640,height:480});
 await win.loadURL('data:text/html,<canvas id="c" width="320" height="240"></canvas><script>const c=document.getElementById("c");const x=c.getContext("2d");x.fillRect(0,0,320,240)</script>');
 win.webContents.debugger.attach('1.3');
 const observer=startStudioNativeMemoryAttribution(${JSON.stringify(out)},win.webContents,()=>app.getAppMetrics());
 for(const cycle of [6,7,8,18,19,20,36,37,38])await observer.boundary(cycle);
 assert.equal((await observer.stop()).status,'COLLECTED_DIAGNOSTIC');
 await assert.rejects(observer.stop(),/NATIVE_MEMORY_ALREADY_STOPPED/u);
 win.destroy();app.exit(0);
}catch(error){console.error(error);win?.destroy();app.exit(1);}});
`);
await runEngineGate('N08', 'engine-product-development/1', 'studio-native-memory-attribution', 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY', [
  { id: 'actual-electron-nine-separately-sealed-single-dump-streams', async run() {
    const env = { ...process.env, NODE_OPTIONS: '' }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 60000);
    const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, timedOut, stdout, stderr }, null, 2));
    assert.equal(exit, 0, stderr); assert.equal(timedOut, false);
    const result = JSON.parse(readFileSync(join(out, 'native-memory-attribution.json'), 'utf8'));
    assert.equal(result.status, 'COLLECTED_DIAGNOSTIC'); assert.equal(result.rows.length, 9);
    for (const row of result.rows) {
      const bytes = readFileSync(join(out, 'native-memory-' + row.cycle + '-trace.json'));
      assert.equal(bytes.length, row.bytes); assert.equal(row.status, 'SEALED');
      const trace = JSON.parse(bytes), events = trace.traceEvents.filter(e => e.args?.dumps?.allocators);
      assert(events.length > 0);
      assert.equal(new Set(events.map(e => JSON.stringify([e.ts, e.id]))).size, 1);
      for (const role of ['Browser', 'Tab', 'GPU']) {
        const owners = row.metrics.filter(m => m.type === role);
        assert.equal(owners.length, 1, role); assert(events.some(e => e.pid === owners[0].pid), role);
      }
    }
    return { output: out, dumps: 9, sealedFiles: 9, qualification: 'NOT_RUN' };
  } },
  { id: 'explicit-dump-provider-failure-remains-incomplete', async run() {
    const failed = mkdtempSync(join(out, 'failure-')), calls = [];
    const contents = { async executeJavaScript() { return {}; }, debugger: { async sendCommand(method) {
      calls.push(method); return method === 'Tracing.requestMemoryDump' ? { success: false } : {};
    } } };
    const observer = startStudioNativeMemoryAttribution(failed, contents, () => []);
    await assert.rejects(observer.boundary(6), /NATIVE_MEMORY_DUMP_UNAVAILABLE/u);
    const result = await observer.stop(); assert.equal(result.status, 'INCOMPLETE');
    assert.equal(result.rows[0].status, 'INCOMPLETE'); assert(calls.includes('Tracing.end'));
    return { output: failed, status: result.status, stoppedFailedTrace: true };
  } },
], [process.argv[1], helper, electron, entry, 'docs/development/contracts/N08-STUDIO-GPU-ALLOCATION-ATTRIBUTION.json'],
() => readdirSync(out, { withFileTypes: true }).flatMap(e => e.isFile() ? [join(out, e.name)] :
  readdirSync(join(out, e.name)).map(n => join(out, e.name, n))));
