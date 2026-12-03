import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from './evidence.ts';
const baseline = process.argv.includes('--baseline');
const contract = 'docs/testing/R16-BOTTOM-NAVIGATION-REUSE.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
assert.equal(hashFile(spec.source), spec.sha256);
const original = readFileSync(spec.source, 'utf8');
const items = original.slice(original.indexOf('const bottomItems:'), original.indexOf('const changeSetStatusLabels'));
const start = original.indexOf('<nav aria-label="底部工具">');
const jsx = original.slice(start, original.indexOf('</nav>', start) + 6);
assert(start > 0 && jsx.includes('runtimeDiagnostics.length'));
const extracted = `import {X} from 'lucide-react';type BottomPanel=string;${items}
export function WorkbenchBottomNavigation({selected,problems,onSelect,onHeight}){const bottomPanel=selected,setBottomPanel=onSelect,setBottomHeight=onHeight;const editorDiagnostics={original:Array(problems).fill(null)},runtimeDiagnostics=[],runtimeInputError=null;return(${jsx});}`;
const base = resolve('artifacts/engine-functional/r16-bottom-navigation'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
writeFileSync(join(out, 'original-bottom-navigation.tsx'), extracted);
const bundled = await build({ entryPoints: ['scripts/engine/r16-bottom-navigation-probe.tsx'], outfile: join(out, 'renderer.js'), bundle: true,
  platform: 'browser', format: 'esm', jsx: 'automatic', metafile: true, define: { 'process.env.NODE_ENV': '"production"' },
  plugins: baseline ? [{ name: 'original-bottom-navigation', setup(b) {
    b.onResolve({ filter: /WorkbenchBottomNavigation\.tsx$/ }, () => ({ path: 'original-bottom-navigation', namespace: 'original' }));
    b.onLoad({ filter: /.*/, namespace: 'original' }, () => ({ contents: extracted, loader: 'tsx', resolveDir: resolve('studio/electron/renderer') }));
  } }] : [], logLevel: 'silent' });
const html = join(out, 'index.html'), entry = join(out, 'main.mjs');
writeFileSync(join(out, 'renderer.css'), readFileSync('studio/electron/renderer/styles.css'));
writeFileSync(html, '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><style>.ide-shell-v2{height:100vh;display:block}.bottom-dock{position:absolute;left:0;right:0;top:0;height:200px}</style><div id="root"></div><script type="module" src="renderer.js"></script>');
writeFileSync(entry, `import assert from 'node:assert/strict';import {app,BrowserWindow} from 'electron';import {writeFileSync} from 'node:fs';
app.setPath('userData',${JSON.stringify(join(out, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');console.log('main-start');void(async()=>{await app.whenReady();console.log('app-ready');const win=new BrowserWindow({width:1600,height:900,webPreferences:{contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});win.webContents.setZoomFactor(1.5);win.webContents.on('console-message',(_e,level,message)=>console.log(JSON.stringify({level,message})));
const js=c=>win.webContents.executeJavaScript(c);const wait=async c=>{for(let i=0;i<100;i++){if(await js(c))return;await new Promise(r=>setTimeout(r,20));}throw Error('Wait '+c)};
const click=async selector=>{const p=await js('(()=>{const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()'),z=win.webContents.getZoomFactor();for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,x:Math.round(p.x*z),y:Math.round(p.y*z),button:'left',clickCount:1});};
const capture=()=>Promise.race([win.webContents.capturePage(),new Promise((_,no)=>setTimeout(()=>no(Error('CAPTURE_TIMEOUT')),10000))]);let result;try{console.log('loading');await win.loadFile(${JSON.stringify(html)});console.log('loaded');win.webContents.setZoomFactor(1.5);await wait('devicePixelRatio===1.5');await wait('!!window.navProbe');console.log('probe-ready');const steady=await js('window.navProbe.steady()');console.log('steady-complete',JSON.stringify({assignments:steady.assignments,buttons:steady.buttons.length}));assert(steady.sameNodes);assert.equal(steady.buttons.length,8);assert.equal(steady.buttons[0].pressed,'true');const dpi=await js('devicePixelRatio');console.log('dpi',dpi);assert.equal(dpi,1.5);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');console.log('painted');writeFileSync(${JSON.stringify(join(out, 'initial.png'))},(await capture()).toPNG());
await js('window.navProbe.setProblems(3)');assert.equal((await js('window.navProbe.state()')).buttons[1].text,'问题3');await click('nav button:nth-child(2)');await wait('window.navProbe.state().selected==="problems"');assert.equal((await js('window.navProbe.state()')).height,110);
await js('document.querySelector(".bottom-close").focus();void 0');win.webContents.sendInputEvent({type:'keyDown',keyCode:'Space'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Space'});await wait('window.navProbe.state().height===32');
await js('window.navProbe.replaceCallbacks();document.querySelector("nav button:nth-child(4)").focus();void 0');win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});win.webContents.sendInputEvent({type:'char',keyCode:'Enter'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});await wait('window.navProbe.state().selected==="debug"');const changed=await js('window.navProbe.state()');assert.equal(changed.height,110);assert(changed.actions.some(a=>a.generation===2&&a.panel==='debug'));assert.equal(changed.buttons[3].pressed,'true');assert.equal(changed.buttons[1].pressed,'false');
await js('window.navProbe.setProblems(0)');assert.equal((await js('window.navProbe.state()')).buttons[1].text,'问题0');const focus=await js('document.activeElement===document.querySelector("nav button:nth-child(4)")');assert(focus);const retirement=await js('window.navProbe.retire()');assert(retirement.restored&&retirement.empty);result={status:'PASS',steady,changed,dpi,focus,retirement,versions:process.versions};}catch(e){console.log('probe-failed',String(e.stack??e));result={status:'FAIL',error:String(e.stack??e)};writeFileSync(${JSON.stringify(join(out, 'failed.png'))},(await capture().catch(()=>({toPNG:()=>Buffer.alloc(0)}))).toPNG());}writeFileSync(${JSON.stringify(join(out, 'result.json'))},JSON.stringify(result,null,2));win.destroy();app.exit(result.status==='PASS'?0:1);})();`);
const electron = createRequire(import.meta.url)('electron') as string;
const syntax = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true }); assert.equal(syntax.status, 0, syntax.stderr);
let result: { status: string; steady: { assignments: number; updates: number }; [key: string]: unknown };
await runEngineGate('R16', spec.identity, 'bottom-navigation', baseline ? 'BASELINE' : 'ACTUAL_COMPONENT_NATIVE_ASSIGNMENT_REUSE_NOT_RSS', [
  { id: 'original-markup-current-count-mouse-keyboard-callback-and-retirement', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [entry], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); let stdout = '', stderr = '';
    child.stdout.on('data', b => {stdout += b;process.stdout.write(b);}); child.stderr.on('data', b => stderr += b);
    const timer = setTimeout(() => child.kill(), 60000);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr }, null, 2));
    result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8')); assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS');
    return { output: out, result };
  } },
  { id: 'six-hundred-unchanged-parent-updates-zero-native-click-assignments', run() {
    assert.equal(result.steady.updates, 600); assert.equal(result.steady.assignments, 0); return result.steady;
  } }
], [contract, spec.source, 'scripts/engine/check-r16-bottom-navigation.ts', 'studio/electron/renderer/styles.css', 'package-lock.json', electron,
  ...Object.keys(bundled.metafile!.inputs).filter(p => !p.startsWith('original:'))],
() => readdirSync(out).filter(n => /[.](json|png|tsx|mjs|js|css)$/.test(n)).map(n => join(out, n)).filter(existsSync));
