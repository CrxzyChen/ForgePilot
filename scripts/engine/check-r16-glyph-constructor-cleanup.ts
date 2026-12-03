import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hashFile, runEngineGate } from './evidence.ts';

const baseline = process.argv.includes('--baseline');
const product = process.argv.includes('--product');
assert(!(baseline && product));
const contract = 'docs/testing/R16-GLYPH-CONSTRUCTOR-CLEANUP.json', spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const original = readFileSync(spec.source, 'utf8').replaceAll('\r\n', '\n');
assert.equal(hashFile(spec.candidate), spec.candidateSha256);
assert([spec.sha256,spec.candidateSha256].includes(hashFile(spec.product)));
if(product)assert.equal(hashFile(spec.product),spec.candidateSha256);
const candidate = baseline ? original : readFileSync(product ? spec.product : spec.candidate, 'utf8');
const base = resolve('artifacts/engine-functional/r16-glyph-constructor-cleanup'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), renderer = join(out, 'renderer.js');
writeFileSync(join(out, 'candidate.ts'), candidate);
const bundle = await build({ stdin: {
  contents: "import './scripts/engine/r16-glyph-metrics-probe.ts'; import './scripts/engine/r16-glyph-bitmap-probe.ts'; import './scripts/engine/r16-glyph-constructor-cleanup-probe.ts';",
  resolveDir: process.cwd(), sourcefile: 'bitmap-entry.ts', loader: 'ts',
}, outfile: renderer, bundle: true, platform: 'browser', format: 'esm', metafile: true, logLevel: 'silent', plugins: [{ name: 'isolated-glyph-implementation', setup(api) {
  api.onResolve({ filter: /^r16-original-glyph-cache$/ }, () => ({ path: resolve(spec.source), namespace: 'frozen-glyph' }));
  api.onLoad({ filter: /.*/, namespace: 'frozen-glyph' }, () => ({ contents: original, loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
  api.onLoad({ filter: /[\\/]native-ui-glyph-cache-v2\.ts$/ }, () => ({ contents: candidate, loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
} }] });
const html = join(out, 'index.html'), preload = join(out, 'preload.cjs'), main = join(out, 'main.cjs'), receipt = join(out, 'result.json');
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
writeFileSync(html, '<script type="module" src="renderer.js"></script>');
writeFileSync(preload, `require('electron').contextBridge.exposeInMainWorld('metricProbe',{font:()=>new Uint8Array(require('node:fs').readFileSync(${JSON.stringify(font)}))});`);
writeFileSync(main, `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{preload:${JSON.stringify(preload)},sandbox:false,backgroundThrottling:false}});let r;try{await w.loadFile(${JSON.stringify(html)});for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.bitmapProbe==="function"'))break;await new Promise(r=>setTimeout(r,25));}const empty=await w.webContents.executeJavaScript('window.constructorCleanupProbe()');const bitmap=await w.webContents.executeJavaScript('window.bitmapProbe()');r={empty,bitmap};try{r.metrics=await w.webContents.executeJavaScript('window.probe()');for(const p of r.metrics.pictures)for(const role of ['original','candidate']){const path=${JSON.stringify(out)}+'/'+role+'-'+p.dpi+'.png';fs.writeFileSync(path,Buffer.from(p[role].split(',')[1],'base64'));p[role]=path;}}catch(e){r.metricsError=String(e.stack??e)}r.status='COMPLETE'}catch(e){r={status:'FAIL',error:String(e.stack??e)}}fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify(r,null,2));w.destroy();app.exit(r.status==='COMPLETE'?0:1)});`);
const electron = createRequire(import.meta.url)('electron') as string;
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const run = spawnSync(electron, [main], { env, windowsHide: true, encoding: 'utf8', timeout: 120000 });
writeFileSync(join(out, 'process.json'), JSON.stringify({ exit: run.status, error: run.error?.message, stdout: run.stdout, stderr: run.stderr }));
const result = JSON.parse(readFileSync(receipt, 'utf8'));
const artifacts = [renderer, html, preload, main, receipt, join(out, 'process.json'), join(out, 'candidate.ts')];
await runEngineGate('R16', 'r16-game-ui-audio/1', baseline ? 'glyph-constructor-cleanup-baseline' : product ? 'glyph-constructor-cleanup-product' : 'glyph-constructor-cleanup-experiment', baseline ? 'BASELINE' : 'CONSTRUCTOR_FAILURE_CLEANUP_NOT_RSS', [
  { id: 'six-constructor-errors-preserve-identity-and-original-code', run() {
    assert.equal(result.empty?.observations.length, 6);
    assert(result.empty.observations.every((r: { sameError: boolean; contextCount: number }) => r.sameError && r.contextCount === 2));
    return result.empty.observations;
  } },
  { id: 'all-failed-constructor-contexts-zero-and-default-font', run() {
    assert(result.empty?.observations.every((r: { reset: boolean }) => r.reset), JSON.stringify(result.empty)); return result.empty.observations;
  } },
  { id: 'six-concurrent-owner-isolations-and-constructor-recoveries', run() {
    assert.equal(result.empty?.independent, 6); assert.equal(result.empty?.recovered, 6); assert.equal(result.empty?.finalContextsEmpty, true); return result.empty;
  } },
  { id: 'original-metrics-pixels-errors-and-lifetimes-at-three-dpi', run() {
    assert.equal(run.status, 0); assert.equal(result.status, 'COMPLETE'); assert(!result.metricsError, result.metricsError);
    assert.equal(result.metrics.comparisons, 18);
    for (const picture of result.metrics.pictures) { artifacts.push(picture.original, picture.candidate); assert(readFileSync(picture.original).equals(readFileSync(picture.candidate))); }
    return { comparisons: result.metrics.comparisons, pictures: result.metrics.pictures };
  } },
  { id: '600-repeated-and-600-changing-warmed-text-zero-native-measurements', run() {
    assert.equal(result.metrics?.repeatedMeasures, 0); assert.equal(result.metrics?.changingMeasures, 0);
    return { repeated: 600, changing: 600, nativeMeasures: 0 };
  } },
  { id: 'bounded-512-pairs-fifo-miss-and-disposal', run() {
    const r = result.metrics; assert(r); assert.equal(r.pressure.metricPairs, 512); assert.equal(r.recentMeasures, 0); assert.equal(r.evictedMeasures, 1);
    assert.equal(r.closed.metricPairs, 0); assert.equal(r.closed.metricContexts, 0); return r.closed;
  } },
  ...['3072-glyph-context-work-bound-and-warm-hits', 'held-lease-eviction-and-never-revived-old-source',
    '2048-pinned-capacity-and-independent-concurrent-owner', 'native-raster-transfer-failures-release-and-recover',
    'all-retained-owner-surfaces-zero-after-disposal'].map(id => ({ id, run() {
      const row = result.bitmap?.results.find((r: { id: string }) => r.id === id);
      assert(row, id); assert.equal(row.status, 'PASS', JSON.stringify(row)); return row.details;
    } })),
], ['scripts/engine/check-r16-glyph-constructor-cleanup.ts', spec.candidate, spec.source, spec.product, contract, font, electron,
  ...Object.keys(bundle.metafile!.inputs).filter(p => p !== 'bitmap-entry.ts' && !p.startsWith('frozen-glyph:'))], () => artifacts);
