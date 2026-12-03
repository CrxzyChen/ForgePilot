import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'electron';
import { messageImages, messagePlan, projectImagePath } from '../studio/electron/renderer/features/copilot/message-images.ts';

assert.equal(
  messageImages('![场景](<D:/game/images/map (1).png>)')[0]?.kind,
  'image',
);
assert.equal(messageImages('[场景](images/map.png)')[0]?.kind, 'image');
assert.equal(messageImages('`![示例](x.png)`')[0]?.kind, 'text');
assert.equal(messageImages('```md\n![示例](x.png)\n```')[0]?.kind, 'text');
assert.equal(messageImages('![未完成](images/map.')[0]?.kind, 'text');
assert.equal(
  projectImagePath('D:/GAME/images/map.png', 'D:/game'),
  'images/map.png',
);
for (const target of [
  '../secret.png',
  'D:/game2/secret.png',
  'https://example.com/a.png',
  '%2e%2e/secret.png',
  'file:///D:/secret.png',
])
  assert.equal(projectImagePath(target, 'D:/game'), null);
const plan =
  '继续返程。\nSTUDIO_PLAN\n- [in_progress] 补给\n- [pending] 交付\n后续说明。';
assert.equal(messagePlan(plan).steps.length, 2);
assert(messagePlan(plan).text.includes('后续说明。'));
assert.equal(messagePlan('```\n' + plan + '\n```').steps.length, 0);

const dir = mkdtempSync(resolve('artifacts/copilot-message-ui-'));
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(dir, 'index.html'),
  '<meta charset="UTF-8"><div id="root"></div><script type="module" src="/fixture.tsx"></script>',
);
writeFileSync(
  join(dir, 'fixture.tsx'),
  `
import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import{CopilotMessage,CopilotPrompt}from ${source('studio/electron/renderer/features/copilot/CopilotMessage.tsx')};
import ${source('studio/electron/renderer/styles.css')};
const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=650;const c=canvas.getContext('2d');c.fillStyle='#193d52';c.fillRect(0,0,1000,650);c.fillStyle='#49cddd';c.fillRect(200,180,600,300);c.fillStyle='#101827';c.font='40px sans-serif';c.fillText('Studio image preview',260,340);const image=canvas.toDataURL();
window.calls=[];window.fail=false;window.aiGameStudio={workspace:{assetPreview:async(path,root)=>{window.calls.push({path,root});return window.fail?{ok:false,error:{message:'图片已删除'}}:{ok:true,value:{path,dataUrl:image}};}}};
function App(){const[text,setText]=useState(${JSON.stringify(plan + '\n[场景图](images/map.png)')});window.setText=setText;return <div className="copilot-panel" style={{width:310,padding:12}}><CopilotPrompt root="D:/game" text={'完整任务要求。'.repeat(100)+'最后一条要求'}/><CopilotMessage root="D:/game" text={text}/></div>}createRoot(document.getElementById('root')).render(<App/>);
`,
);
await build({
  configFile: false,
  root: dir,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(dir, 'dist') },
});
writeFileSync(
  join(dir, 'runner.cjs'),
  `
const{app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');const fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(dir, 'profile'))});const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{const win=new BrowserWindow({width:960,height:640,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,offscreen:true}});const ev=s=>win.webContents.executeJavaScript(s);const until=async s=>{for(let i=0;i<100;i++){if(await ev(s))return;await delay(30)}throw Error('Timeout '+s)};
try{await win.loadFile(${JSON.stringify(join(dir, 'dist/index.html'))});await until('!!document.querySelector(".copilot-image-open img")');
assert.deepEqual(await ev('window.calls'),[{path:'images/map.png',root:'D:/game'}]);
assert.equal(await ev('document.querySelector(".copilot-message-prompt").open'),false);assert.equal(await ev('document.querySelector(".copilot-message-plan")'),null);
assert.equal(await ev('document.body.innerText.includes("STUDIO_PLAN")'),false);
assert.equal(await ev('document.body.innerText.includes("继续返程。") && document.body.innerText.includes("后续说明。")'),true);
assert.equal(await ev('document.querySelector(".copilot-message-prompt").getBoundingClientRect().height<100'),true);
await ev('document.querySelector(".copilot-message-prompt summary").click()');assert.equal(await ev('document.querySelector(".copilot-message-prompt").innerText.includes("最后一条要求")'),true);await ev('document.querySelector(".copilot-message-prompt summary").click()');
const geometry=[];for(const zoom of [1,1.5]){win.webContents.setZoomFactor(zoom);await delay(100);await ev('document.querySelector(".copilot-image-open").click()');await until('!!document.querySelector("dialog[open]")');
const g=await ev('(()=>{const r=document.querySelector("dialog").getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:innerWidth,h:innerHeight}})()');assert(g.x>=0&&g.y>=0&&g.right<=g.w+1&&g.bottom<=g.h+1,JSON.stringify(g));geometry.push({zoom,...g});
await delay(150);fs.writeFileSync(${JSON.stringify(dir)}+'/preview-'+zoom+'.png',(await win.webContents.capturePage()).toPNG());
await ev('document.querySelector("dialog header button").click()');assert.equal(await ev('document.querySelector(".copilot-image-canvas").dataset.actualSize'), 'true');
win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await until('!document.querySelector("dialog")');}
await ev('window.fail=true;window.setText("![缺失图片](images/missing.png)")');await until('!!document.querySelector("[role=alert]")');await ev('window.fail=false;document.querySelector(".copilot-image-status button").click()');await until('!!document.querySelector(".copilot-image-open img")');
await ev('window.setText("![外部图片](https://example.com/private.png)")');await until('document.querySelector(".copilot-image-status")?.innerText.includes("不在当前项目")');assert.equal(await ev('window.calls.some(x=>x.path.startsWith("https:"))'),false);
fs.writeFileSync(${JSON.stringify(dir)}+'/result.json',JSON.stringify({passed:true,geometry,checks:['local link and image syntax','project binding','lazy image load','modal and actual-size toggle','Escape','100/150 percent geometry','original prompt disclosure','no duplicate plan card or protocol in assistant text','progress prose retained','missing image retry','external URL not fetched','code examples preserved']},null,2));win.destroy();app.quit();}catch(e){console.error(e);win.destroy();app.exit(1)}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(dir, 'runner.cjs')],
  { encoding: 'utf8', timeout: 60000, windowsHide: true },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(JSON.stringify({ passed: true, evidence: dir }));
