import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from '../engine/evidence.ts';

const contractPath=resolve('docs/development/contracts/N08-STUDIO-DIAGNOSTIC-PANEL-LAYER.json');
const contract=JSON.parse(readFileSync(contractPath,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/diagnostic-panel-layer-'));
const electron=createRequire(import.meta.url)('electron');
const styles=['styles.css','player-diagnostic-panel.css'].map(name=>resolve('studio/electron/renderer',name));
for(const path of styles)copyFileSync(path,join(out,path.split(/[\\/]/).at(-1)));
writeFileSync(join(out,'index.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="player-diagnostic-panel.css">
<style>body{padding:24px;background:#090b10}.player-diagnostic-panel{width:620px}</style>
<section class="player-diagnostic-panel"><div class="player-diagnostic-actions"><button>启动诊断窗口</button><button class="player-diagnostic-danger">强制停止…</button><button>读取控制器上传</button></div></section>`);
const main=join(out,'main.mjs');
writeFileSync(main,`import assert from 'node:assert/strict';import {app,BrowserWindow,nativeImage} from 'electron';import {writeFileSync} from 'node:fs';
const out=${JSON.stringify(out)},css=${JSON.stringify(contract.selectedCss)};app.setPath('userData',out+'/user');
app.whenReady().then(async()=>{let win,result;const rows=[];try{
win=new BrowserWindow({show:false,width:700,height:200,webPreferences:{contextIsolation:true,nodeIntegration:false}});await win.loadFile(out+'/index.html');win.showInactive();
const port=win.webContents.debugger;port.attach('1.3');let layers=[];
port.on('message',(_e,method,p)=>{if(method==='LayerTree.layerTreeDidChange')layers=p.layers??[];});
const command=async(method,params={})=>{let timer;try{return await Promise.race([port.sendCommand(method,params),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('BUTTON_PAINT_TIMEOUT:'+method)),15000);})]);}finally{clearTimeout(timer);}};
const js=s=>win.webContents.executeJavaScript(s),stable=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
await command('DOM.enable');await command('CSS.enable');await command('LayerTree.enable');
const doc=await command('DOM.getDocument'),nodes=(await command('DOM.querySelectorAll',{nodeId:doc.root.nodeId,selector:'button'})).nodeIds;assert.equal(nodes.length,3);
const states=[['normal',[],false],['hover',['hover'],false],['active',['hover','active'],false],['focus-visible',['focus','focus-visible'],false],['disabled',[],true],['disabled-hover',['hover'],true]];
for(const dpi of [1,1.5,2]){
 win.webContents.setZoomFactor(dpi);win.setContentSize(Math.round(700*dpi),Math.round(200*dpi));await stable();assert.equal(await js('devicePixelRatio'),dpi);
 for(const [state,pseudo,disabled] of states){
  await js('[...document.querySelectorAll("button")].forEach(b=>b.disabled='+disabled+');void 0');
  for(const nodeId of nodes)await command('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:pseudo});
  const arms=[];
  for(const mode of ['border','shadow']){
   await js('(()=>{document.getElementById("border-experiment")?.remove();'+(mode==='shadow'?'const s=document.createElement("style");s.id="border-experiment";s.textContent='+JSON.stringify(css)+';document.head.appendChild(s);':'')+'})()');await stable();
   const geometry=await js('[...document.querySelectorAll("section,.player-diagnostic-actions,button")].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,text:e.textContent,rect:[r.x,r.y,r.width,r.height]}})');
   const png=Buffer.from((await command('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false})).data,'base64');assert.equal(png.readUInt32BE(16),Math.round(700*dpi));assert.equal(png.readUInt32BE(20),Math.round(200*dpi));const screenshot=nativeImage.createFromBuffer(png);writeFileSync(out+'/'+dpi+'-'+state+'-'+mode+'.png',png);
   const candidates=layers.filter(l=>l.drawsContent&&l.backendNodeId===doc.root.backendNodeId);assert.equal(candidates.length,1);
   let snapshot;try{snapshot=await command('LayerTree.makeSnapshot',{layerId:candidates[0].layerId});
    const log=await command('LayerTree.snapshotCommandLog',{snapshotId:snapshot.snapshotId});assert(Buffer.byteLength(JSON.stringify(log))<=2*1024*1024);
    writeFileSync(out+'/'+dpi+'-'+state+'-'+mode+'-commands.json',JSON.stringify(log));
    const counts={};for(const c of log.commandLog)counts[c.method]=(counts[c.method]??0)+1;
    arms.push({mode,geometry,counts,layers:layers.filter(l=>l.drawsContent),size:screenshot.getSize(),bitmap:screenshot.toBitmap()});
   }finally{if(snapshot)await command('LayerTree.releaseSnapshot',{snapshotId:snapshot.snapshotId});}
  }
  const [a,b]=arms;assert.deepEqual(a.size,b.size);let changedPixels=0,maxChannelDelta=0;
  for(let i=0;i<a.bitmap.length;i+=4){let different=false;for(let c=0;c<4;c++){const delta=Math.abs(a.bitmap[i+c]-b.bitmap[i+c]);different||=delta!==0;maxChannelDelta=Math.max(maxChannelDelta,delta);}if(different)changedPixels++;}
  rows.push({dpi,state,geometryEqual:JSON.stringify(a.geometry)===JSON.stringify(b.geometry),rgbaEqual:changedPixels===0,changedPixels,maxChannelDelta,arms:arms.map(({bitmap,...arm})=>arm)});
  writeFileSync(out+'/comparisons.json',JSON.stringify(rows,null,2));
 }
}
await command('LayerTree.disable');result={status:rows.length===18&&rows.every(r=>r.geometryEqual&&r.rgbaEqual)?'PASS':'FAIL',rows,versions:process.versions};
}catch(error){result={status:'FAIL',error:String(error.stack??error),rows};}finally{writeFileSync(out+'/receipt.json',JSON.stringify(result,null,2));win?.destroy();app.exit(result.status==='PASS'?0:1);}});`);
await runEngineGate('N08','engine-product-development/1','studio-diagnostic-panel-layer','NEUTRAL_PAINT_EXPERIMENT_NOT_QUALIFICATION',[{
 id:'18-dpi-state-exact-pixel-geometry-and-command-pairs',async run(){
  const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
  const child=spawn(electron,[main],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stderr='',timedOut=false;
  child.stderr.on('data',b=>{stderr+=b;});const timer=setTimeout(()=>{timedOut=true;child.kill();},90000);
  const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
  writeFileSync(join(out,'process.json'),JSON.stringify({exit,timedOut,stderr},null,2));
  const receipt=JSON.parse(readFileSync(join(out,'receipt.json'),'utf8'));
  assert.equal(timedOut,false);assert.equal(receipt.rows.length,18,receipt.error);
  assert.equal(exit,0,JSON.stringify({error:receipt.error,failures:receipt.rows.filter(r=>!r.rgbaEqual||!r.geometryEqual).map(({arms,...r})=>r),receipt:join(out,'receipt.json')}));
  assert.equal(receipt.status,'PASS');assert(receipt.rows.filter(r=>r.state.startsWith('disabled')).every(r=>(r.arms[1].counts.drawPath??0)<(r.arms[0].counts.drawPath??0)),'No disabled path isolation');
  return{receipt:join(out,'receipt.json'),comparisons:18,qualification:'NOT_RUN'};
 }
}], [process.argv[1],contractPath,...styles,electron,main,join(out,'index.html')],
()=>readdirSync(out,{withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(out,e.name)));
console.log(JSON.stringify({raw:out}));
