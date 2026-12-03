import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';
import { hashFile, runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-viewport-frame-source'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), renderer = join(out, 'renderer.js');
const contract = 'docs/testing/R16-VIEWPORT-FRAME-SOURCE.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const originalSource = resolve(spec.source);
assert.equal(hashFile(originalSource), spec.sha256);
const plugin = mikktspaceBundlePlugin();
const bundle = await build({ entryPoints: ['scripts/engine/r16-viewport-frame-source-probe.tsx'], outfile: renderer,
  bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic', metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'embedded-mikktspace', setup(b) {
    b.onLoad({ filter: /[\\/]EngineViewport\.tsx$/ }, () => {
      const source = readFileSync(baseline ? originalSource : 'studio/electron/renderer/EngineViewport.tsx', 'utf8');
      const marker = '  const [uiOwnsInput, setUiOwnsInput] = useState(false);';
      assert.equal(source.split(marker).length, 2);
      const counter = "  Reflect.set(globalThis, '__viewportContentRenders', Number(Reflect.get(globalThis, '__viewportContentRenders') ?? 0) + 1);\n";
      const instrumented = source.replace(marker, counter + marker);
      writeFileSync(join(out, 'viewport-observer-source.tsx'), instrumented);
      writeFileSync(join(out, 'counter-manifest.json'), JSON.stringify({original: baseline ? originalSource : resolve('studio/electron/renderer/EngineViewport.tsx'), originalSha256: hashFile(baseline ? originalSource : 'studio/electron/renderer/EngineViewport.tsx'), marker, counter, productChange: false}, null, 2));
      return { contents: instrumented, loader: 'tsx', resolveDir: resolve('studio/electron/renderer') };
    });
    b.onResolve({ filter: /^mikktspace$/ }, () => ({ path: 'mikktspace', namespace: 'embedded' }));
    b.onLoad({ filter: /.*/, namespace: 'embedded' }, () => ({ contents: plugin.load(plugin.resolveId('mikktspace')!), loader: 'js' }));
  } }], logLevel: 'silent' });
const html = join(out, 'index.html'), main = join(out, 'main.mjs');
writeFileSync(html, '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#090b10}.engine-viewport{position:relative;width:1280px;height:720px}.engine-viewport-surface{position:absolute;width:100%;height:100%;left:0;top:0}.engine-viewport-overlay{z-index:1}button{position:relative;z-index:2}</style><div id="root"></div><script type="module" src="renderer.js"></script>');
writeFileSync(main, `import {app,BrowserWindow} from 'electron';import {writeFileSync,appendFileSync} from 'node:fs';
const progress=value=>appendFileSync(${JSON.stringify(join(out, 'progress.ndjson'))},JSON.stringify({at:Date.now(),value})+'\\n');progress('main-loaded');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
void (async()=>{await app.whenReady();progress('ready');const w=new BrowserWindow({width:1980,height:1200,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});w.webContents.setZoomFactor(1.5);w.webContents.on('console-message',(_event,level,message)=>progress({level,message}));w.webContents.on('render-process-gone',(_event,details)=>progress({rendererGone:details}));
let result;try{await w.loadFile(${JSON.stringify(html)});w.webContents.setZoomFactor(1.5);progress('page-loaded');for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.probe==="function"'))break;await new Promise(r=>setTimeout(r,25));}
const probe=await w.webContents.executeJavaScript('window.probe()');writeFileSync(${JSON.stringify(join(out, 'viewport.png'))},(await w.webContents.capturePage()).toPNG());const retirement=await w.webContents.executeJavaScript('window.retire()');result={status:'PASS',probe,retirement,versions:process.versions};}catch(e){result={status:'FAIL',error:String(e.stack??e)};writeFileSync(${JSON.stringify(join(out, 'failed.png'))},(await w.webContents.capturePage()).toPNG());}
writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify(result,null,2));w.destroy();app.exit(result.status==='PASS'?0:1);})();`);
const electron = createRequire(import.meta.url)('electron') as string;
const syntax = spawnSync(process.execPath, ['--check', main], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const artifacts = [renderer, html, main, join(out, 'viewport-observer-source.tsx'), join(out, 'counter-manifest.json')]; if (existsSync(join(out, 'renderer.css'))) artifacts.push(join(out, 'renderer.css'));
let result: { status: string; probe: { repeatedContentRenders: number; repeatedClickAssignments: number; repeatedAssignments: number; repeatedTargetFilters: number; sameCallbackAcrossSnapshots: boolean; snapshots: number; dpi: number }; retirement: { staleDraws: number } };
await runEngineGate('R16', 'r16-game-ui-audio/1', 'viewport-frame-source', baseline ? 'BASELINE' : 'ACTUAL_COMPONENT_BINDING_LIFETIME_NOT_RSS_QUALIFICATION', [
  { id: 'actual-viewport600-snapshots-source-change-latest-callback-visibility-retry-unmount', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
    const timer = setTimeout(() => child.kill(), 90000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    const log = join(out, 'process.json'); writeFileSync(log, JSON.stringify({ exit, stdout, stderr }, null, 2)); artifacts.push(log);
    if (existsSync(join(out, 'progress.ndjson'))) artifacts.push(join(out, 'progress.ndjson'));
    const receipt = join(out, 'result.json'); if (existsSync(receipt)) artifacts.push(receipt);
    for (const name of ['viewport.png', 'failed.png']) if (existsSync(join(out, name))) artifacts.push(join(out, name));
    result = JSON.parse(readFileSync(receipt, 'utf8')); assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS');
    assert.equal(result.probe.snapshots, 600); assert.equal(result.probe.dpi, 1.5); assert.equal(result.retirement.staleDraws, 0);
    return { receipt, ...result };
  } },
  { id: 'changing600-snapshots-zero-content-renders', run() {
    assert.equal(result.probe.repeatedContentRenders, 0); assert.equal(result.probe.repeatedClickAssignments, 0); assert.equal(result.probe.repeatedTargetFilters, 0); assert.equal(result.probe.repeatedAssignments, 0); assert(result.probe.sameCallbackAcrossSnapshots); return result.probe;
  } },
], ['scripts/engine/check-r16-viewport-frame-source.ts', contract, originalSource, 'scripts/mikktspace-bundle-plugin.mjs', 'docs/testing/R16-VIEWPORT-RESOURCE-TARGET-REUSE.json', 'docs/testing/R16-VIEWPORT-TARGET-OBSERVER.json', 'package-lock.json', electron,
  ...Object.keys(bundle.metafile!.inputs).filter(p => !p.startsWith('embedded:'))], () => artifacts);
