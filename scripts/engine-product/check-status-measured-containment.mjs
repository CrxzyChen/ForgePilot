/** Isolated real Chromium layout/pixel trial before adopting any shell change. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {hashFile} from '../engine/evidence.ts';
const require=createRequire(import.meta.url),electron=require('electron');
const contract=resolve('docs/development/contracts/N08-STATUS-MEASURED-CONTAINMENT-TRIAL.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sources))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/status-measured-containment-trial-'));
const cssPath=resolve('studio/electron/renderer/styles.css'),css=readFileSync(cssPath,'utf8');
const html=join(out,'index.html'),script=join(out,'main.cjs');
writeFileSync(html,`<!doctype html><meta charset="utf-8"><style>${css}\nhtml,body{margin:0;width:100%;height:100%;background:#111820}.status-bar{height:24px;width:100%;box-sizing:border-box}.trial{contain:size layout paint;white-space:pre}</style><footer class="status-bar"><button>main</button><span>0 errors · 0 warnings</span><span class="status-spacer"></span><span>desktop</span><span id="status"></span><button>登录 Codex</button><button>关闭项目</button></footer>`);
writeFileSync(script,`const {app,BrowserWindow}=require('electron');const fs=require('fs');const assert=require('assert/strict');let w;const rows=[];
app.whenReady().then(async()=>{w=new BrowserWindow({width:1200,height:100,show:false,webPreferences:{backgroundThrottling:false}});await w.loadFile(${JSON.stringify(html)});
const evaluate=s=>w.webContents.executeJavaScript(s);const frame=()=>evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
try{for(const zoom of [1,1.25,1.5]){w.webContents.setZoomFactor(zoom);for(const status of ['running','paused','stopped','failed'])for(const tick of [9,99,999,10000]){
const text=status+' · Tick '+tick;
await evaluate('(()=>{const e=document.querySelector("#status");e.className="";e.style.width="";e.style.height="";e.replaceChildren(document.createTextNode('+JSON.stringify(status)+'),document.createTextNode(" · Tick "),document.createTextNode('+JSON.stringify(String(tick))+'));})()');await frame();
const geometry=()=>evaluate('Array.from(document.querySelector("footer").children,e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height}})');
const before=await geometry(),a=await w.webContents.capturePage();
await evaluate('(()=>{const e=document.querySelector("#status");e.className="trial";e.style.width="'+before[4].width+'px";e.style.height="'+before[4].height+'px";})()');await frame();const after=await geometry(),b=await w.webContents.capturePage();
const ab=a.toBitmap(),bb=b.toBitmap();assert.equal(ab.length,bb.length);let changed=0;for(let i=0;i<ab.length;i+=4)if(ab[i]!==bb[i]||ab[i+1]!==bb[i+1]||ab[i+2]!==bb[i+2]||ab[i+3]!==bb[i+3])changed++;
const row={zoom,status,tick,before,after,changedPixels:changed,equalGeometry:JSON.stringify(before)===JSON.stringify(after)};rows.push(row);
if(changed&&!fs.existsSync(${JSON.stringify(join(out,'first-before.png'))})){fs.writeFileSync(${JSON.stringify(join(out,'first-before.png'))},a.toPNG());fs.writeFileSync(${JSON.stringify(join(out,'first-after.png'))},b.toPNG());}
}}fs.writeFileSync(${JSON.stringify(join(out,'cases.json'))},JSON.stringify({rows},null,2));}finally{w.destroy();app.quit();}}).catch(e=>{fs.writeFileSync(${JSON.stringify(join(out,'error.txt'))},String(e.stack));app.exit(1)});`);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const run=spawnSync(electron,[script],{env,encoding:'utf8',windowsHide:true,timeout:60000});writeFileSync(join(out,'process.json'),JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr},null,2));
assert(!run.error);assert.equal(run.status,0);const{rows}=JSON.parse(readFileSync(join(out,'cases.json'),'utf8'));assert.equal(rows.length,48);
const failures=rows.filter(r=>r.changedPixels||!r.equalGeometry);const record={identity:'n08-status-measured-containment-trial/1',status:failures.length?'REJECTED_VISUAL_OR_GEOMETRY_CHANGE':'PIXEL_AND_GEOMETRY_EQUIVALENT',cases:rows.length,failures:failures.map(({zoom,status,tick,changedPixels,equalGeometry})=>({zoom,status,tick,changedPixels,equalGeometry})),productionChanged:false,qualification:'NOT_RUN',hashes:Object.fromEntries([contract,cssPath,html,script,join(out,'cases.json'),join(out,'process.json'),import.meta.filename].map(p=>[p,hashFile(p)]))};writeFileSync(join(out,'result.json'),JSON.stringify(record,null,2));console.log(JSON.stringify({path:join(out,'result.json'),status:record.status,cases:rows.length,failures:failures.length,first:record.failures[0]}));
