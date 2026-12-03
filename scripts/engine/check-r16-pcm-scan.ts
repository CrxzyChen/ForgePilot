import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';

const candidate = process.argv.includes('--candidate');
const contract = 'docs/testing/R16-PCM-SCAN.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const selected = candidate ? 'artifacts/engine-functional/r16-pcm-scan/candidate-output.ts' : spec.source;
const base = resolve('artifacts/engine-functional/r16-pcm-scan'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const renderer = join(out, 'renderer.js');
const bundle = await build({ entryPoints: ['scripts/engine/r16-pcm-scan-probe.ts'], outfile: renderer,
  bundle: true, platform: 'browser', format: 'esm', metafile: true, logLevel: 'silent', sourcemap: true,
  plugins: [{ name: 'pcm-isolated-candidate', setup(api) {
    api.onLoad({ filter: /[\\/]native-audio-output-v2\.ts$/ }, () => ({
      contents: readFileSync(selected, 'utf8'), loader: 'ts', resolveDir: resolve('studio/electron/renderer'),
    }));
  } }],
});
const html = join(out, 'index.html'), main = join(out, 'main.cjs'), receipt = join(out, 'result.json'), profile = join(out, 'profile.json');
writeFileSync(html, '<script type="module" src="renderer.js"></script>');
writeFileSync(main, `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{backgroundThrottling:false}});let result;
try{await w.loadFile(${JSON.stringify(html)});for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.preparePcmScan==="function"'))break;await new Promise(r=>setTimeout(r,25));}
const preparation=await w.webContents.executeJavaScript('window.preparePcmScan()');
w.webContents.debugger.attach('1.3');const c=(m,p={})=>w.webContents.debugger.sendCommand(m,p);
await c('HeapProfiler.startSampling',{samplingInterval:4096,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
const work=await w.webContents.executeJavaScript('window.runPcmScan()');
const sampled=await c('HeapProfiler.stopSampling');fs.writeFileSync(${JSON.stringify(profile)},JSON.stringify(sampled));
result={status:'PASS',preparation,work,versions:process.versions,qualification:'NOT_RUN',forcedGc:false,scope:'Actual native PCM; injected device. Cumulative allocation sampling, not RSS or audible output.'};
}catch(e){result={status:'FAIL',error:String(e.stack??e)}}
fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify(result,null,2));w.destroy();app.exit(result.status==='PASS'?0:1)});`);
const electron = createRequire(import.meta.url)('electron') as string;
const files = [renderer, renderer + '.map', html, main, receipt, profile, join(out, 'process.json'), join(out, 'allocation.json')];
await runEngineGate('R16', 'r16-game-ui-audio/1', candidate ? 'pcm-scan-candidate' : 'pcm-scan-baseline', candidate ? 'ISOLATED_CANDIDATE_NOT_PRODUCT_OR_RSS' : 'BASELINE', [
  { id: 'six-owners24-native-pcm-admissions192-voices-and-retirement', run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const run = spawnSync(electron, [main], { env, windowsHide: true, encoding: 'utf8', timeout: 60000 });
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit: run.status, error: run.error?.message, stdout: run.stdout, stderr: run.stderr }));
    const result = JSON.parse(readFileSync(receipt, 'utf8'));
    assert.equal(run.status, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS');
    assert.equal(result.work.totalStarts, 192); assert.equal(result.work.totalStops, 192);
    assert.equal(result.work.totalSamples, 2304000); assert.equal(result.work.loads, 24); assert.equal(result.work.decodes, 24);
    const sampled = JSON.parse(readFileSync(profile, 'utf8'));
    type Node = { selfSize: number; callFrame: { functionName: string }; children: Node[] };
    const sums: Record<string, number> = {};
    const walk = (node: Node) => { const name = node.callFrame.functionName || '(anonymous)'; sums[name] = (sums[name] ?? 0) + node.selfSize; for (const child of node.children ?? []) walk(child); };
    walk(sampled.profile.head);
    const allocation = { role: candidate ? 'candidate' : 'baseline', estimatedPcmScanBytes: Object.entries(sums).filter(([name]) => name.includes('pump') || name.includes('validateFinitePcmChunk')).reduce((n, [, size]) => n + size, 0), byFunction: Object.entries(sums).sort((a, b) => b[1] - a[1]), sampleCount: sampled.profile.samples.length, sampleInterval: 4096, qualification: 'NOT_RUN' };
    writeFileSync(join(out, 'allocation.json'), JSON.stringify(allocation, null, 2));
    return { receipt, profile, ...allocation, work: result.work };
  } },
], [contract, spec.source, selected, electron, 'scripts/engine/check-r16-pcm-scan.ts', 'scripts/engine/evidence.ts', ...Object.keys(bundle.metafile!.inputs)], () => files.filter(p => { try { readFileSync(p); return true; } catch { return false; } }));
