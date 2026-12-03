import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const baselinePath = resolve('artifacts/engine-product/N08/paint-upstream-baseline-qyun4k1d/result.json');
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
assert.equal(hashFile(baseline.snapshot), baseline.hashes[baseline.snapshot]);
const originalPath = resolve('scripts/engine/r16-paint-resize-probe.mjs');
let source = readFileSync(originalPath, 'utf8'); const edits = [];
function change(before, after) {
  assert.equal(source.split(before).length, 2, before);
  source = source.replace(before, () => after); edits.push({ before, after });
}
change("const base = {kind:'label'", "const base = {kind:'button'");
change("update(width,height,dpi,text='国')", "update(width,height,dpi,text='国',flags={})");
change('clipped:{x:0,y:0,width,height}})),removed:[]', 'clipped:{x:0,y:0,width,height},...flags.node})),removed:[]');
change('focus:null,diagnostics:[],work:null', 'focus:flags.focus??null,diagnostics:[],work:null');
change("if(kind.startsWith('resize-dpi-')) {", `if(kind==='stable-shell-semantics') {
      const a=make(Original,'original',2),b=make(Candidate,'candidate',2);
      const states=[
        [128,32,1,'初始',{}],[128,32,1,'更新',{focus:'text-0'}],
        [128,32,1,'禁用',{node:{enabled:false}}],[128,32,1,'隐藏',{node:{visible:false}}],
        [128,32,1,'恢复',{focus:'text-1'}],[128,32,1.5,'高分屏',{}],
        [128,32,2,'裁剪',{node:{clipped:{x:8,y:4,width:88,height:24}}}],
        [128,32,2,'',{}],[128,32,1,'恢复文字',{focus:'text-0'}],
        [128,32,1,'重复',{}],[128,32,1,'重复',{}]
      ];
      const capture=owner=>[...owner.root.children].map(e=>({
        attributes:[...e.attributes].map(a=>[a.name,a.value]).sort(),
        fill:[...e.firstElementChild.attributes].map(a=>[a.name,a.value]).sort(),
        rect:(()=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height]})(),
      }));
      const mutations=new MutationObserver(()=>{});mutations.observe(b.root,{childList:true,subtree:true});
      let identities,previousDpi;let comparisons=0;
      for(const state of states){a.update(...state);b.update(...state);
        const removed=mutations.takeRecords().flatMap(r=>[...r.removedNodes]);
        if(previousDpi===state[2])check(!removed.some(e=>e instanceof Element&&(e.classList.contains('native-ui2-node')||e.classList.contains('native-ui2-fill'))),'Live shell was detached');
        previousDpi=state[2];
        if(!identities)identities=[...b.root.children].map(e=>({outer:e,fill:e.firstElementChild}));
        else identities.forEach((p,i)=>check(b.root.children[i]===p.outer&&p.outer.firstElementChild===p.fill,'Semantic/fill identity changed'));
        check(JSON.stringify(capture(a))===JSON.stringify(capture(b)),'Semantic, focus or geometry divergence');
        check(JSON.stringify(picture(a))===JSON.stringify(picture(b)),'Changed completed pixels');
        check(b.surface.work.created<=4&&b.surface.work.spareNodes<=2,'Unbounded owners');comparisons++;
      }
      mutations.disconnect();
      detail={comparisons,stableSemanticAndFillNodes:2,states:states.map(([width,height,dpi,text,flags])=>({width,height,dpi,text,flags}))};
      checks.push('stable-semantic-and-fill-identities','no-shell-detach-for-ordinary-deltas','exact-completed-pixels','focus-enabled-visible-clip-and-DPI-parity','empty-canvas-detach-and-restore','bounded-double-buffer');
    } else if(kind.startsWith('resize-dpi-')) {`);
let reversed = source;
for (const edit of [...edits].reverse()) { assert.equal(reversed.split(edit.after).length, 2); reversed = reversed.replace(edit.after, () => edit.before); }
assert.equal(reversed, readFileSync(originalPath, 'utf8'));
const out = mkdtempSync(resolve('artifacts/engine-product/N08/ui-stable-shell-'));
writeFileSync(join(out, 'probe.mjs'), source);
writeFileSync(join(out, 'method.json'), JSON.stringify({ originalPath, originalSha256: hashFile(originalPath), edits, qualification: 'NOT_RUN' }, null, 2));
const bundled = await build({ stdin: { contents: source, loader: 'js', resolveDir: resolve('scripts/engine') }, outfile: join(out, 'renderer.js'), bundle: true, metafile: true, platform: 'browser', logLevel: 'silent',
  plugins: [{ name: 'frozen-surface', setup(api) {
    api.onResolve({ filter: /^r16-frozen-paint-surface$/ }, () => ({ path: baseline.snapshot, namespace: 'frozen-surface' }));
    api.onLoad({ filter: /.*/, namespace: 'frozen-surface' }, () => ({ contents: readFileSync(baseline.snapshot, 'utf8'), loader: 'ts', resolveDir: resolve('studio/electron/renderer') }));
  } }] });
copyFileSync('third-party/ai-game-sans-sc/AIGameSansSC.ttf', join(out, 'font.ttf'));
writeFileSync(join(out, 'index.html'), '<!doctype html><link rel="stylesheet" href="renderer.css"><script src="renderer.js"></script>');
const main = join(out, 'main.mjs');
writeFileSync(main, `import {app,BrowserWindow} from 'electron';import {writeFileSync} from 'node:fs';const out=${JSON.stringify(out)},kind=process.argv[2];app.setPath('userData',out+'/user-'+kind);app.whenReady().then(async()=>{let win,result;try{win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false}});await win.loadFile(out+'/index.html');result=await win.webContents.executeJavaScript('window.runCleanup('+JSON.stringify(kind)+')');result.versions=process.versions;}catch(e){result={status:'FAIL',error:String(e.stack??e)};}finally{writeFileSync(out+'/'+kind+'.json',JSON.stringify(result,null,2));win?.destroy();app.exit(result.status==='PASS'?0:1);}});`);
const electron = createRequire(import.meta.url)('electron');
await runEngineGate('N08', 'engine-product-development/1', 'ui-stable-shell', 'REAL_ELECTRON_SURFACE_NOT_MEMORY_QUALIFICATION', ['stable-shell-semantics', 'staging-failure-atomicity', '200-node-staging-bound'].map(kind => ({ id: kind, async run() {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(electron, [main, kind], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = ''; child.stderr.on('data', b => { stderr += b; });
  const timer = setTimeout(() => child.kill(), 45000);
  const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => clearTimeout(timer));
  const path = join(out, kind + '.json'), receipt = JSON.parse(readFileSync(path, 'utf8'));
  writeFileSync(join(out, kind + '-process.json'), JSON.stringify({ exit, stderr }));
  assert.equal(exit, 0, JSON.stringify(receipt)); assert.equal(receipt.status, 'PASS');
  return { receipt: path, checks: receipt.checks, detail: receipt.detail };
} })), [process.argv[1], baselinePath, baseline.snapshot, originalPath, 'docs/development/contracts/N08-UI-STABLE-SHELL.json', electron, 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', ...Object.keys(bundled.metafile.inputs).filter(p => p !== '<stdin>' && !p.startsWith('frozen-surface:'))],
() => readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => join(out, e.name)));
console.log(JSON.stringify({ raw: out }));
