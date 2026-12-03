import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hashFile, runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--legacy-control');
const preCapacity = JSON.parse(readFileSync('docs/testing/R16-UI-CAPACITY-GLYPH-PARITY-v1.json','utf8'));
assert.equal(hashFile(preCapacity.source),preCapacity.sha256);
const contract = baseline ? 'docs/testing/R16-GLYPH-METRICS.json' : 'docs/testing/R16-UI-CAPACITY-GLYPH-PARITY-v1.json', spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const base = resolve('artifacts/engine-functional/r16-ui-capacity-glyph-parity'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), renderer = join(out, 'renderer.js');
const original = readFileSync(spec.source, 'utf8');
const bundle = await build({ entryPoints: ['scripts/engine/r16-glyph-metrics-probe.ts'], outfile: renderer,
  bundle: true, platform: 'browser', format: 'esm', metafile: true, logLevel: 'silent', plugins: [{ name: 'frozen-glyph-oracle', setup(api) {
    api.onResolve({ filter: /^r16-original-glyph-cache$/ }, () => ({ path: resolve(spec.source), namespace: 'frozen-glyph' }));
    api.onLoad({ filter: /.*/, namespace: 'frozen-glyph' }, () => ({ contents: original, loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
    if (baseline) api.onLoad({ filter: /[\\/]native-ui-glyph-cache-v2\.ts$/ }, () => ({ contents: readFileSync(preCapacity.source,'utf8'), loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
  } }] });
const html = join(out, 'index.html'), preload = join(out, 'preload.cjs'), main = join(out, 'main.cjs'), receipt = join(out, 'result.json');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
writeFileSync(html, '<script type="module" src="renderer.js"></script>');
writeFileSync(preload, `require('electron').contextBridge.exposeInMainWorld('metricProbe',{font:()=>new Uint8Array(require('node:fs').readFileSync(${JSON.stringify(font)}))});`);
writeFileSync(main, `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},sandbox:false,backgroundThrottling:false}});let r;try{await w.loadFile(${JSON.stringify(html)});for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.probe==="function"'))break;await new Promise(r=>setTimeout(r,25));}r=await w.webContents.executeJavaScript('window.probe()');for(const p of r.pictures)for(const role of ['original','candidate']){const path=${JSON.stringify(out)}+'/'+role+'-'+p.dpi+'.png';fs.writeFileSync(path,Buffer.from(p[role].split(',')[1],'base64'));p[role]=path;}r.status='PASS'}catch(e){r={status:'FAIL',error:String(e.stack??e)}}fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify(r,null,2));w.destroy();app.exit(r.status==='PASS'?0:1)});`);
const electron = createRequire(import.meta.url)('electron') as string;
const artifacts = [renderer, html, preload, main, receipt, join(out, 'process.json')];
let result: {
  status: string; comparisons: number;
  pictures: Array<{ original: string; candidate: string }>;
  repeatedMeasures: number; changingMeasures: number;
  pressure: { metricPairs?: number }; recentMeasures: number; evictedMeasures: number;
  closed: { metricPairs?: number; metricContexts?: number };
};
await runEngineGate('R16', 'r16-game-ui-audio/1', 'ui-capacity-glyph-parity', baseline ? 'BASELINE' : 'PRE_CAPACITY_SOURCE_PIXEL_METRIC_AND_WORK_PARITY', [
  { id: 'original-metrics-pixels-errors-and-lifetimes-at-three-dpi', run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const run = spawnSync(electron, [main], { env, windowsHide: true, encoding: 'utf8', timeout: 60000 });
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit: run.status, error: run.error?.message, stdout: run.stdout, stderr: run.stderr }));
    result = JSON.parse(readFileSync(receipt, 'utf8')); assert.equal(result.status, 'PASS', JSON.stringify(result)); assert.equal(run.status, 0);
    assert.equal(result.comparisons, 18);
    for (const picture of result.pictures) { artifacts.push(picture.original, picture.candidate); assert(readFileSync(picture.original).equals(readFileSync(picture.candidate))); }
    return { receipt, ...result };
  } },
  { id: '600-repeated-and-600-changing-warmed-text-zero-native-measurements', run() {
    assert.equal(result.repeatedMeasures, 0); assert.equal(result.changingMeasures, 0);
    return { repeated: 600, changing: 600, nativeMeasures: 0 };
  } },
  { id: 'bounded-512-pairs-fifo-miss-and-disposal', run() {
    assert.equal(result.pressure.metricPairs, 512); assert.equal(result.recentMeasures, 0); assert.equal(result.evictedMeasures, 1);
    assert.equal(result.closed.metricPairs, 0); assert.equal(result.closed.metricContexts, 0);
    return { bound: 512, recentMeasures: 0, evictedMeasures: 1, postClosePairs: 0 };
  } },
], [process.argv[1]!, 'docs/testing/R16-UI-CAPACITY-GLYPH-PARITY-v1.json', preCapacity.source, 'scripts/engine/check-r16-glyph-metrics.ts', spec.source, contract, font, electron,
  ...Object.keys(bundle.metafile!.inputs).filter(p => !p.startsWith('frozen-glyph:'))], () => artifacts);
