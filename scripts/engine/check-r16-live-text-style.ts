import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hashFile, runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--baseline'), contract = 'docs/testing/R16-LIVE-TEXT-STYLE.json';
const spec = JSON.parse(readFileSync(contract, 'utf8')); assert.equal(hashFile(spec.source), spec.sha256);
const original = readFileSync(spec.source, 'utf8').replaceAll('\r\n', '\n');
let candidate = original;
if (!baseline) {
  const edits = [
    ['  readonly #root: HTMLElement;', '  readonly #root: HTMLElement;\n  #textStyle?: CSSStyleDeclaration;'],
    ['    this.#root = root;', '    this.#root = root;\n    this.#textStyle = getComputedStyle(root);'],
    ['context.fillStyle = getComputedStyle(this.#root)', 'context.fillStyle = this.#textStyle!'],
    ['  dispose() {', '  dispose() {\n    this.#textStyle = undefined;'],
  ];
  for (const [from, to] of edits) { assert.equal(candidate.split(from!).length, 2); candidate = candidate.replace(from!, to!); }
}
const base = resolve('artifacts/engine-functional/r16-live-text-style'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')); writeFileSync(join(out, 'candidate.ts'), candidate);
const bundle = await build({ entryPoints: ['scripts/engine/r16-live-text-style-probe.ts'], outfile: join(out, 'renderer.js'), bundle: true, platform: 'browser', format: 'esm', metafile: true, logLevel: 'silent', plugins: [{ name: 'isolated-surface', setup(api) {
  api.onResolve({ filter: /^r16-original-surface$/ }, () => ({ path: resolve(spec.source), namespace: 'original-surface' }));
  api.onLoad({ filter: /.*/, namespace: 'original-surface' }, () => ({ contents: original, loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
  api.onLoad({ filter: /[\\/]native-ui-surface-v2\.ts$/ }, () => ({ contents: candidate, loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
} }] });
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'), receipt = join(out, 'result.json');
writeFileSync(join(out, 'index.html'), '<script type="module" src="renderer.js"></script>');
writeFileSync(join(out, 'preload.cjs'), `require('electron').contextBridge.exposeInMainWorld('styleProbe',{font:()=>new Uint8Array(require('node:fs').readFileSync(${JSON.stringify(font)}))});`);
writeFileSync(join(out, 'main.cjs'), `const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{sandbox:false,preload:${JSON.stringify(join(out, 'preload.cjs'))}}});let result;try{await w.loadFile(${JSON.stringify(join(out, 'index.html'))});for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.probe==="function"'))break;await new Promise(r=>setTimeout(r,25));}result={status:'PASS',...await w.webContents.executeJavaScript('(()=>{try{return window.probe()}catch(e){return {status:"FAIL",error:String(e.stack??e)}}})()')}}catch(e){result={status:'FAIL',error:String(e.stack??e)}}fs.writeFileSync(${JSON.stringify(receipt)},JSON.stringify(result,null,2));w.destroy();app.exit(result.status==='PASS'?0:1)});`);
const electron = createRequire(import.meta.url)('electron') as string, env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const ran = spawnSync(electron, [join(out, 'main.cjs')], { env, windowsHide: true, encoding: 'utf8', timeout: 60000 });
writeFileSync(join(out, 'process.json'), JSON.stringify({ exit: ran.status, error: ran.error?.message, stdout: ran.stdout, stderr: ran.stderr }));
const result = JSON.parse(readFileSync(receipt, 'utf8'));
await runEngineGate('R16', 'r16-game-ui-audio/1', baseline ? 'live-text-style-baseline' : 'live-text-style-experiment', baseline ? 'BASELINE' : 'ISOLATED_NATIVE_STYLE_WORK_AND_PIXELS_NOT_RSS', [
  { id: 'three-dpi-600-changing-paints-and-eight-css-invalidations', run() {
    assert.equal(ran.status, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS'); assert.equal(result.totalComparisons, 1824); assert.equal(result.rows.length, 3);
    return result;
  } },
  { id: 'one-native-style-declaration-per-surface', run() {
    assert.equal(result.status, 'PASS');
    for (const row of result.rows) { assert.equal(row.warmed.original.calls, 600); assert.equal(row.warmed.original.unique, 600); assert.equal(row.warmed.candidate.calls, 1); assert.equal(row.warmed.candidate.unique, 1); }
    return { rows: result.rows.map((r: { dpi: number; warmed: unknown }) => ({ dpi: r.dpi, warmed: r.warmed })) };
  } },
], [process.argv[1]!, contract, spec.source, electron, font, ...Object.keys(bundle.metafile!.inputs).filter(p => !p.startsWith('original-surface:'))], () => ['renderer.js', 'candidate.ts', 'index.html', 'preload.cjs', 'main.cjs', 'process.json', 'result.json'].map(p => join(out, p)));
