import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { mikktspaceBundlePlugin } from '../mikktspace-bundle-plugin.mjs';
import { runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--baseline');
const base = resolve('artifacts/engine-functional/r16-solid-canvas'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), renderer = join(out, 'renderer.js');
const plugin = mikktspaceBundlePlugin();
const bundle = await build({ entryPoints: ['scripts/engine/r16-solid-canvas-probe.tsx'], outfile: renderer,
  bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic', metafile: true,
  define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'embedded-mikktspace', setup(b) {
    b.onResolve({ filter: /^mikktspace$/ }, () => ({ path: 'mikktspace', namespace: 'embedded' }));
    b.onLoad({ filter: /.*/, namespace: 'embedded' }, () => ({ contents: plugin.load(plugin.resolveId('mikktspace')!), loader: 'js' }));
  } }], logLevel: 'silent' });
const html = join(out, 'index.html'), main = join(out, 'main.mjs');
writeFileSync(html, '<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#090b10}.engine-viewport{position:relative;width:1280px;height:720px}.engine-viewport-surface{position:absolute;width:100%;height:100%;left:0;top:0}.engine-viewport-overlay{z-index:1}button{position:relative;z-index:2}</style><div id="root"></div><script type="module" src="renderer.js"></script>');
writeFileSync(main, `import {app,BrowserWindow} from 'electron';import {writeFileSync,appendFileSync} from 'node:fs';
const progress=value=>appendFileSync(${JSON.stringify(join(out, 'progress.ndjson'))},JSON.stringify({at:Date.now(),value})+'\\n');progress('main-loaded');
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
void (async()=>{await app.whenReady();progress('ready');const w=new BrowserWindow({width:2700,height:1650,webPreferences:{backgroundThrottling:false,contextIsolation:true,nodeIntegration:false}});w.webContents.setZoomFactor(1.5);w.webContents.on('console-message',(_event,level,message)=>progress({level,message}));w.webContents.on('render-process-gone',(_event,details)=>progress({rendererGone:details}));
let result;try{await w.loadFile(${JSON.stringify(html)});w.webContents.setZoomFactor(1.5);progress('page-loaded');for(let i=0;i<200;i++){if(await w.webContents.executeJavaScript('typeof window.step==="function"'))break;await new Promise(r=>setTimeout(r,25));}
const probe=[];for(const dpi of [1,1.5,2]){w.webContents.setZoomFactor(dpi);w.setContentSize(Math.round(1320*dpi),Math.round(760*dpi));for(const name of ['default','opaque','alpha','transparent','mutable','stable','session','shape','back-empty','hidden','grid','scene','resize','restore-size','visibility','failure','recovery']){const row=await w.webContents.executeJavaScript('window.step('+JSON.stringify(name)+')');probe.push(row);const png=(await w.webContents.capturePage({x:0,y:0,width:Math.round(row.logical[0]*dpi),height:Math.round(row.logical[1]*dpi)})).toPNG();writeFileSync(${JSON.stringify(out)}+'/'+dpi+'-'+name+'.png',png);}}const retirement=await w.webContents.executeJavaScript('window.retire()');result={status:'PASS',probe,retirement,versions:process.versions};}catch(e){result={status:'FAIL',error:String(e.stack??e)};writeFileSync(${JSON.stringify(join(out, 'failed.png'))},(await w.webContents.capturePage()).toPNG());}
writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify(result,null,2));w.destroy();app.exit(result.status==='PASS'?0:1);})();`);
const electron = createRequire(import.meta.url)('electron') as string;
const syntax = spawnSync(process.execPath, ['--check', main], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const artifacts = [renderer, html, main]; if (existsSync(join(out, 'renderer.css'))) artifacts.push(join(out, 'renderer.css'));
let result: { status: string; probe: { name:string;solid:boolean;width:number;height:number;logical:number[];dpi:number }[]; retirement: { width: number; height: number; subscriptions: number } };
await runEngineGate('R16', 'r16-game-ui-audio/1', 'solid-canvas', baseline ? 'BASELINE' : 'ACTUAL_SOLID_CANVAS_STORAGE_NOT_RSS_QUALIFICATION', [
  { id: 'three-DPR-17-states-input-transition-error-and-retirement', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = ''; child.stdout.on('data', b => stdout += b); child.stderr.on('data', b => stderr += b);
    const timer = setTimeout(() => child.kill(), 90000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    const log = join(out, 'process.json'); writeFileSync(log, JSON.stringify({ exit, stdout, stderr }, null, 2)); artifacts.push(log);
    if (existsSync(join(out, 'progress.ndjson'))) artifacts.push(join(out, 'progress.ndjson'));
    const receipt = join(out, 'result.json'); if (existsSync(receipt)) artifacts.push(receipt);
    for (const name of readdirSync(out).filter(n=>n.endsWith('.png'))) if (existsSync(join(out, name))) artifacts.push(join(out, name));
    result = JSON.parse(readFileSync(receipt, 'utf8')); assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS');
    assert.equal(result.probe.length,51); for(const r of result.probe){const png=readFileSync(join(out,r.dpi+'-'+r.name+'.png'));assert.equal(png.readUInt32BE(16),Math.round(r.logical[0]!*r.dpi));assert.equal(png.readUInt32BE(20),Math.round(r.logical[1]!*r.dpi));} assert.deepEqual([...new Set(result.probe.map(r=>r.dpi))],[1,1.5,2]); for(const r of result.probe.filter(r=>!r.solid)){ assert.equal(r.width,Math.round(r.logical[0]*r.dpi)); assert.equal(r.height,Math.round(r.logical[1]*r.dpi)); } assert.deepEqual(result.retirement, { width: 0, height: 0, subscriptions: 0 });
    return { receipt, ...result };
  } },
  { id: 'empty-Game-raster-storage-one-pixel', run() {
    const rows=result.probe.filter(r=>r.solid);assert.equal(rows.length,39);for(const r of rows)assert.deepEqual([r.width,r.height],[1,1],r.name+'@'+r.dpi);return{states:rows.length,maximumPixels:Math.max(...rows.map(r=>r.width*r.height))};
  } },
], ['scripts/engine/check-r16-solid-canvas.ts', 'scripts/mikktspace-bundle-plugin.mjs', 'docs/testing/R16-SOLID-CANVAS-STORAGE.json', 'package-lock.json', electron,
  ...Object.keys(bundle.metafile!.inputs).filter(p => !p.startsWith('embedded:'))], () => artifacts);
