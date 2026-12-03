import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const contractPath=resolve('docs/development/contracts/N08-STUDIO-METRIC-FLOW.json');
const contract=JSON.parse(readFileSync(contractPath,'utf8'));
const baselinePath=resolve(contract.baseline),baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(hashFile(baseline.source),baseline.sha256);assert.equal(hashFile(baseline.snapshot),baseline.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/metric-flow-check-'));
const electron=createRequire(import.meta.url)('electron');
copyFileSync(baseline.source,join(out,'styles.css'));
writeFileSync(join(out,'index.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css">
<style>body{margin:0;padding:24px;background:#090b10}.runtime-summary-grid{width:900px}</style>
<div class="runtime-summary-grid"><article><small>Tick</small><strong>0</strong></article><article><small>权威状态哈希</small><code>—</code></article><article><small>脚本内存</small><strong>—</strong></article><article><small>Events</small><strong>0</strong></article></div>`);
const main=join(out,'main.mjs');
writeFileSync(main,`import assert from 'node:assert/strict';import {app,BrowserWindow} from 'electron';import {writeFileSync} from 'node:fs';
const out=${JSON.stringify(out)},css=${JSON.stringify(contract.selectedCss)};app.setPath('userData',out+'/user');
app.whenReady().then(async()=>{let win,result;const rows=[];try{
 win=new BrowserWindow({show:false,width:1050,height:600,webPreferences:{contextIsolation:true,nodeIntegration:false}});
 await win.loadFile(out+'/index.html');const port=win.webContents.debugger;port.attach('1.3');
 const js=s=>win.webContents.executeJavaScript(s),stable=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 const states=[['0','—','—','0'],['123456789','0123456789abcdef','12345.6 KiB','987654321'],['12345678901234567890','abcdef0123456789','123456789.9 KiB','99999999999999999999']];
 for(const dpi of [1,1.5,2]){
  await port.sendCommand('Emulation.setDeviceMetricsOverride',{width:1050,height:600,deviceScaleFactor:dpi,mobile:false});
  for(const width of [900,430,260,120])for(const [state,texts] of states.entries()){
   await js('document.querySelector(".runtime-summary-grid").style.width='+JSON.stringify(width+'px')+';[...document.querySelectorAll("article strong,article code")].forEach((e,i)=>e.textContent='+JSON.stringify(texts)+'[i]);void 0');
   const arms=[];
   for(const mode of ['grid','flex','reference']){
    await js('(()=>{document.getElementById("flex-rule")?.remove();for(const box of document.querySelectorAll(".runtime-summary-content"))box.replaceWith(...box.childNodes);'+(mode!=='grid'?'const s=document.createElement("style");s.id="flex-rule";s.textContent='+JSON.stringify(mode==='flex'?css:'.runtime-summary-content{display:contents}')+';document.head.appendChild(s);for(const article of document.querySelectorAll("article")){const box=document.createElement("div");box.className="runtime-summary-content";box.append(...article.childNodes);article.appendChild(box);}':'')+'})()');
    await stable();
    const geometry=await js('[...document.querySelectorAll("article,article small,article strong,article code")].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,text:e.textContent,rect:[r.x,r.y,r.width,r.height]}})');
    const computed=await js('[...document.querySelectorAll("article")].map(e=>{const s=getComputedStyle(e),box=e.querySelector(".runtime-summary-content");return{display:s.display,direction:s.flexDirection,contain:s.contain,radius:s.borderRadius,gap:s.gap,contentDisplay:box?getComputedStyle(box).display:null}})');
    const image=await win.webContents.capturePage();writeFileSync(out+'/'+dpi+'-'+width+'-'+state+'-'+mode+'.png',image.toPNG());
    arms.push({mode,geometry,computed,size:image.getSize(),bitmap:image.toBitmap()});
   }
   const [a,b,reference]=arms;assert.deepEqual(a.size,b.size);assert.deepEqual(a.size,reference.size);let changedPixels=0,maxChannelDelta=0;
   for(let i=0;i<a.bitmap.length;i+=4){let different=false;for(let c=0;c<4;c++){const d=Math.abs(a.bitmap[i+c]-b.bitmap[i+c]);different||=d!==0;maxChannelDelta=Math.max(maxChannelDelta,d);}if(different)changedPixels++;}
   const geometryEqual=JSON.stringify(a.geometry)===JSON.stringify(b.geometry);
   assert(a.computed.every(c=>c.display==='grid'&&c.contentDisplay===null));assert(b.computed.every(c=>c.display==='block'&&c.contentDisplay==='flex'&&c.contain==='layout paint'&&c.radius==='0px'&&c.gap==='7px'));assert(reference.computed.every(c=>c.display==='grid'&&c.contentDisplay==='contents'));
   const referenceGeometryEqual=JSON.stringify(a.geometry)===JSON.stringify(reference.geometry),referenceRgbaEqual=a.bitmap.equals(reference.bitmap);
   rows.push({dpi,width,state,geometryEqual,rgbaEqual:changedPixels===0,referenceGeometryEqual,referenceRgbaEqual,changedPixels,maxChannelDelta,arms:arms.map(({bitmap,...arm})=>arm)});
   writeFileSync(out+'/comparisons.json',JSON.stringify(rows,null,2));
  }
 }
 result={status:rows.length===36&&rows.every(r=>r.geometryEqual&&r.rgbaEqual&&r.referenceGeometryEqual&&r.referenceRgbaEqual)?'PASS':'FAIL',rows,versions:process.versions};
}catch(error){result={status:'FAIL',error:String(error.stack??error),rows};}finally{writeFileSync(out+'/receipt.json',JSON.stringify(result,null,2));win?.destroy();app.exit(result.status==='PASS'?0:1);}});`);
await runEngineGate('N08','engine-product-development/1','studio-metric-flow','NEUTRAL_RENDERER_PARITY_NOT_QUALIFICATION',[{
 id:'36-dpi-width-text-full-pixel-and-child-geometry-pairs',async run(){
  const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stderr='',timedOut=false;
  child.stderr.on('data',b=>{stderr+=b;});const timer=setTimeout(()=>{timedOut=true;child.kill();},90000);
  const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,timedOut,stderr},null,2));
  const receipt=JSON.parse(readFileSync(join(out,'receipt.json'),'utf8'));
  assert.equal(timedOut,false);assert.equal(receipt.rows.length,36);
  const failures=receipt.rows.filter(r=>!r.geometryEqual||!r.rgbaEqual).map(({arms,...row})=>row);
  assert.equal(exit,0,JSON.stringify({error:receipt.error,failures,receipt:join(out,'receipt.json')}));assert.equal(receipt.status,'PASS');
  return{receipt:join(out,'receipt.json'),comparisons:36,qualification:'NOT_RUN'};
 }
}], [process.argv[1],contractPath,baselinePath,baseline.source,baseline.snapshot,electron,main,join(out,'index.html')],
()=>readdirSync(out,{withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(out,e.name)));
console.log(JSON.stringify({raw:out}));
