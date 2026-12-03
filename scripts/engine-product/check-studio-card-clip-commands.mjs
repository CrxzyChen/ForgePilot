import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEngineGate } from '../engine/evidence.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/card-clip-commands-'));
const electron = createRequire(import.meta.url)('electron');
const style = resolve('studio/electron/renderer/styles.css');
copyFileSync(style, join(out, 'styles.css'));
writeFileSync(join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css">
<style>body{margin:0;padding:24px;width:960px;background:#090b10}.runtime-summary-grid{width:900px}</style>
<div class="runtime-summary-grid"><article><small>Tick</small><strong>123456789</strong></article><article><small>权威状态哈希</small><code>0123456789abcdef</code></article><article><small>脚本内存</small><strong>12345.6 KiB</strong></article><article><small>Events</small><strong>987654321</strong></article></div>`);
const main = join(out, 'main.mjs');
writeFileSync(main, `import assert from 'node:assert/strict';import {app,BrowserWindow} from 'electron';import {writeFileSync} from 'node:fs';
const out=${JSON.stringify(out)};app.setPath('userData',out+'/user');
app.whenReady().then(async()=>{let win,result;try{
win=new BrowserWindow({show:false,width:1050,height:250,webPreferences:{contextIsolation:true,nodeIntegration:false}});
await win.loadFile(out+'/index.html');
const port=win.webContents.debugger;port.attach('1.3');let layers=[];
port.on('message',(_event,method,params)=>{if(method==='LayerTree.layerTreeDidChange')layers=params.layers??[];});
const command=async(method,params={})=>{let timer;try{return await Promise.race([port.sendCommand(method,params),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('CLIP_COMMAND_TIMEOUT:'+method)),15000);})]);}finally{clearTimeout(timer);}};
await command('DOM.enable');await command('LayerTree.enable');
const rows=[];
const stable=()=>win.webContents.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
for(const dpi of [1,1.5,2]){
 await command('Emulation.setDeviceMetricsOverride',{width:1050,height:250,deviceScaleFactor:dpi,mobile:false});
 const arms=[];
 for(const mode of ['original','rectangular']){
  await win.webContents.executeJavaScript('(()=>{document.getElementById("clip-rule")?.remove();'+(mode==='rectangular'?'const s=document.createElement("style");s.id="clip-rule";s.textContent=".runtime-summary-grid article{border-radius:0}";document.head.appendChild(s);':'')+'})()');
  await stable();
  const geometry=await win.webContents.executeJavaScript('[...document.querySelectorAll("article,article>*")].map(e=>{const r=e.getBoundingClientRect();return{tag:e.tagName,text:e.textContent,rect:[r.x,r.y,r.width,r.height]}})');
  const screenshot=await win.webContents.capturePage();writeFileSync(out+'/'+dpi+'-'+mode+'.png',screenshot.toPNG());
  const document=await command('DOM.getDocument');const candidates=layers.filter(l=>l.drawsContent&&l.backendNodeId===document.root.backendNodeId);
  assert.equal(candidates.length,1,JSON.stringify({root:document.root.backendNodeId,layers}));
  const layer=candidates[0];let snapshot;
  try{snapshot=await command('LayerTree.makeSnapshot',{layerId:layer.layerId});
   const log=await command('LayerTree.snapshotCommandLog',{snapshotId:snapshot.snapshotId});
   const json=JSON.stringify(log);assert(Buffer.byteLength(json)<=2*1024*1024,'CLIP_COMMAND_CAPACITY');
   writeFileSync(out+'/'+dpi+'-'+mode+'-commands.json',json);assert(log.commandLog.length>0);
   const counts={};for(const c of log.commandLog)counts[c.method]=(counts[c.method]??0)+1;
   arms.push({mode,geometry,bitmap:screenshot.toBitmap(),counts,layer});
  }finally{if(snapshot)await command('LayerTree.releaseSnapshot',{snapshotId:snapshot.snapshotId});}
 }
 const [a,b]=arms;assert.deepEqual(a.geometry,b.geometry);assert.deepEqual(a.bitmap,b.bitmap);
 assert((a.counts.clipRRect??0)>0,'No original rounded clip observed');assert.equal(b.counts.clipRRect??0,0,'Rounded clip retained');
 const text=count=>Object.entries(count).filter(([name])=>/text/i.test(name)).reduce((n,[,value])=>n+value,0);
 assert(text(a.counts)>0);assert.equal(text(a.counts),text(b.counts));
 rows.push({dpi,arms:arms.map(({bitmap,...arm})=>arm),geometryEqual:true,rgbaEqual:true});
}
await command('LayerTree.disable');result={status:'PASS',rows,versions:process.versions};
}catch(error){result={status:'FAIL',error:String(error.stack??error)};}finally{writeFileSync(out+'/receipt.json',JSON.stringify(result,null,2));win?.destroy();app.exit(result.status==='PASS'?0:1);}});`);
await runEngineGate('N08', 'engine-product-development/1', 'studio-card-clip-commands', 'ACTUAL_CHROMIUM_PAINT_COMMANDS_NOT_QUALIFICATION', [{
  id: 'installed-renderer-three-dpi-pixels-and-clip-command-parity', async run() {
    const env = { ...process.env, NODE_OPTIONS: '' }; delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [main], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '', timedOut = false;
    child.stderr.on('data', b => { stderr += b; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 90000);
    const exit = await new Promise((yes, no) => { child.once('close', yes); child.once('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, timedOut, stderr }, null, 2));
    const receipt = JSON.parse(readFileSync(join(out, 'receipt.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(receipt)); assert.equal(timedOut, false); assert.equal(receipt.status, 'PASS');
    assert.equal(receipt.rows.length, 3);
    return { receipt: join(out, 'receipt.json'), rows: receipt.rows, qualification: 'NOT_RUN' };
  },
}], [process.argv[1], style, electron, main, 'docs/development/contracts/N08-STUDIO-CARD-CLIP-MECHANISM.json'],
() => readdirSync(out, { withFileTypes: true }).filter(e => e.isFile()).map(e => join(out, e.name)));
console.log(JSON.stringify({ raw: out }));
