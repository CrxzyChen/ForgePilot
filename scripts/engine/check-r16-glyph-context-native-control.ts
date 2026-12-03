import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { perRecordObserverSource, reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const contract = 'docs/testing/R16-GLYPH-CONTEXT-NATIVE-CONTROL.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.baseline), spec.baselineSha256);
assert.equal(hashFile(spec.product), spec.baselineSha256);
assert.equal(hashFile(spec.candidate), spec.candidateSha256);
const base = resolve('artifacts/engine-functional/r16-glyph-context-native-control');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const electron = createRequire(import.meta.url)('electron') as string;
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const inputs = new Set<string>([contract, spec.product, spec.baseline, spec.candidate, font, electron,
  'scripts/engine/check-r16-glyph-context-native-control.ts', 'scripts/engine/evidence.ts',
  'scripts/engine/owned-process-observer-source.ts', 'scripts/engine/owned-process-tree.py',
  'scripts/engine/lifecycle-record-writes.ts', 'package-lock.json']);
const files: string[] = [];
for (const mode of ['baseline', 'candidate'] as const) {
  const renderer = join(out, mode + '.js');
  const bundled = await build({ entryPoints: ['scripts/engine/r16-glyph-context-native-control-probe.ts'],
    bundle: true, format: 'esm', platform: 'browser', outfile: renderer, metafile: true, logLevel: 'silent',
    plugins: [{ name: 'isolated-context-owner', setup(api) {
      api.onLoad({ filter: /[\\/]native-ui-glyph-cache-v2\.ts$/ }, () => ({
        contents: readFileSync(spec[mode], 'utf8'), loader: 'ts', resolveDir: resolve('studio/electron/renderer'),
      }));
    } }],
  });
  for (const p of Object.keys(bundled.metafile!.inputs)) inputs.add(p);
  files.push(renderer);
}
type Arm = { mode: string; pid: number; rootBirth: string; cycles: Array<{
  cycle: number; pngSha256: string; renderer: { pid: number; birth: string; rssBytes: number; privateBytes: number };
  tree: { rssBytes: number }; frame: { frames: number; finalDpi: number; dimensions: number[]; logicalWidthSum: number;
  nativeContexts: number; live: unknown; closed: { entries: number; bytes: number; leases: number; measurementPixels: number }; remainingCanvases: number };
}>; raw: string };
const arms: Arm[] = [];
let aborted = false;
await runEngineGate('R16', 'r16-game-ui-audio/1', 'glyph-context-native-control', 'SIX_PROCESS_ISOLATED_RENDERER_DIAGNOSTIC_NOT_ADOPTION_OR_FULL_QUALIFICATION', [
  ...(spec.arms as string[]).map((mode, index) => ({ id: `independent-parent-${index}-${mode}`, async run() {
    assert(!aborted, 'Prior arm incomplete; no overlapping or replacement arm');
    const arm = join(out, 'arm-' + index + '-' + mode); mkdirSync(arm);
    const html = join(arm, 'index.html'), preload = join(arm, 'preload.cjs'), main = join(arm, 'main.mjs');
    writeFileSync(html, `<html><body style="margin:0;background:#18232b"><script type="module" src="../${mode}.js"></script></body></html>`);
    writeFileSync(preload, `require('electron').contextBridge.exposeInMainWorld('contextProbe',{font:()=>new Uint8Array(require('node:fs').readFileSync(${JSON.stringify(font)}))});`);
    writeFileSync(main, `import assert from 'node:assert/strict';import {execFile} from 'node:child_process';import {writeFileSync} from 'node:fs';import {createHash} from 'node:crypto';import {app,BrowserWindow} from 'electron';
const out=${JSON.stringify(arm)},write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value));
app.setPath('userData',out+'/user-data');
${perRecordObserverSource(ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py')))}
app.whenReady().then(async()=>{let win,failed,rendererPid,rendererBirth;const cycles=[];
try{win=new BrowserWindow({show:false,width:700,height:700,webPreferences:{preload:${JSON.stringify(preload)},sandbox:false,backgroundThrottling:false}});await win.loadFile(${JSON.stringify(html)});win.showInactive();
for(let i=0;i<200;i++){if(await win.webContents.executeJavaScript('typeof window.contextControlCycle==="function"'))break;await new Promise(r=>setTimeout(r,25));}
assert.equal(await win.webContents.executeJavaScript('typeof window.contextControlCycle==="function"'),true);rendererPid=win.webContents.getOSProcessId();write('initial-tree',await tree('initial'));
for(let cycle=0;cycle<30;cycle++){const frame=await win.webContents.executeJavaScript('window.contextControlCycle('+cycle+')');const png=Buffer.from(frame.png.split(',')[1],'base64');delete frame.png;writeFileSync(out+'/cycle-'+cycle+'.png',png);const pngSha256=createHash('sha256').update(png).digest('hex');
const owned=await tree('closed-'+cycle);assert.equal(win.webContents.getOSProcessId(),rendererPid);const renderer=owned.processes.find(p=>p.pid===rendererPid);assert(renderer);rendererBirth??=renderer.birthFileTime100ns;assert.equal(renderer.birthFileTime100ns,rendererBirth);assert.equal(owned.rssBytes,owned.processes.reduce((n,p)=>n+p.rssBytes,0));
assert.equal(frame.frames,120);assert.equal(frame.remainingCanvases,0);for(const key of ['entries','bytes','leases','measurementPixels'])assert.equal(frame.closed[key],0);
const row={cycle,frame,pngSha256,renderer:{pid:rendererPid,birth:rendererBirth,rssBytes:renderer.rssBytes,privateBytes:renderer.privateBytes},tree:owned,metrics:app.getAppMetrics()};cycles.push(row);write('cycle-'+cycle,row);console.log(JSON.stringify({arm:${index},mode:${JSON.stringify(mode)},cycle:cycle+1,total:30}));}
}catch(error){failed=String(error.stack??error);}finally{write('result',{status:failed?'FAIL':'PASS',failed,mode:${JSON.stringify(mode)},pid:process.pid,rootBirth,rendererPid,rendererBirth,cycles,versions:process.versions,qualification:'NOT_RUN',scope:'Isolated glyph context renderer diagnostic, not fullWorkbench; no forcedGC or exclusions.'});win?.destroy();app.exit(failed?1:0);}});`);
    files.push(html, preload, main);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const started = Date.now(); let stdout = '', stderr = '';
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', data => { stdout += data; process.stdout.write(data); });
    child.stderr.on('data', data => { stderr = (stderr + data).slice(-65536); });
    const timer = setTimeout(() => { aborted = true; child.kill(); }, 180000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    if (exit !== 0) aborted = true;
    writeFileSync(join(arm, 'process.json'), JSON.stringify({ exit, stdout, stderr, elapsedMs: Date.now() - started }));
    // Child is terminal before aggregating records; no sampling/build overlap.
    const records = reconstructLifecycleRecords(arm);
    for (const name of readdirSync(arm)) if (name.endsWith('.json') || name.endsWith('.png')) files.push(join(arm, name));
    assert.equal(exit, 0, stderr); assert.equal(records.cycles, 30); assert.equal(records.observations, 31);
    const result = JSON.parse(readFileSync(join(arm, 'result.json'), 'utf8')) as Arm & { status: string };
    assert.equal(result.status, 'PASS');
    for (const [i, row] of result.cycles.entries()) assert.equal(row.frame.nativeContexts, mode === 'candidate' ? 2 : (i + 1) * 2);
    result.raw = arm; arms.push(result);
    return { receipt: join(arm, 'result.json'), pid: result.pid, rootBirth: result.rootBirth, records };
  } })),
  { id: 'all-six-parents-exact-work-and-predeclared-renderer-memory-signal', run() {
    assert.equal(arms.length, 6); assert.equal(new Set(arms.map(a => a.pid + ':' + a.rootBirth)).size, 6);
    const rows = arms.map(a => {
      const warm = a.cycles[0]!.renderer.rssBytes, treeWarm = a.cycles[0]!.tree.rssBytes;
      const growth = a.cycles.map(c => (c.renderer.rssBytes - warm) / 1048576);
      return { mode: a.mode, pid: a.pid, peakRendererMiB: Math.max(...growth), finalRendererMiB: growth.at(-1),
        peakTreeMiB: Math.max(...a.cycles.map(c => (c.tree.rssBytes - treeWarm) / 1048576)), raw: a.raw };
    });
    for (let i = 0; i < 30; i++) for (const arm of arms.slice(1)) {
      const expected = arms[0]!.cycles[i]!, actual = arm.cycles[i]!;
      assert.equal(actual.pngSha256, expected.pngSha256);
      for (const key of ['frames', 'finalDpi', 'dimensions', 'logicalWidthSum', 'live', 'closed', 'remainingCanvases'] as const)
        assert.deepEqual(actual.frame[key], expected.frame[key]);
    }
    const median = (mode: string) => rows.filter(r => r.mode === mode).map(r => r.peakRendererMiB).sort((a, b) => a - b)[1]!;
    const baselineMedian = median('baseline'), candidateMedian = median('candidate');
    const pairsLower = [0, 2, 4].every(i => {
      const pair = rows.slice(i, i + 2); return pair.find(r => r.mode === 'candidate')!.peakRendererMiB < pair.find(r => r.mode === 'baseline')!.peakRendererMiB;
    });
    const diagnosticSignal = baselineMedian > 0 && baselineMedian - candidateMedian >= 2 && candidateMedian <= baselineMedian * .8 && pairsLower;
    const analysis = { rows, baselineMedian, candidateMedian, pairsLower, diagnosticSignal, productAdopted: false, qualification: 'NOT_RUN' };
    const path = join(out, 'analysis.json'); writeFileSync(path, JSON.stringify(analysis, null, 2)); files.push(path); return analysis;
  } },
], [...inputs], () => files);
