import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import electronPath from 'electron';

const repository = resolve('.');
const temporary = temporaryFixture('p38-model-controls');
const evidence = evidenceRun('p38-model-controls');
const source = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(temporary, 'index.html'),
  '<!doctype html><html><head><meta charset="UTF-8"></head><body><div id="root"></div><script type="module" src="/fixture.tsx"></script></body></html>',
);
writeFileSync(
  join(temporary, 'fixture.tsx'),
  `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {CopilotApprovalQueue} from ${source('studio/electron/renderer/CopilotApprovalQueue.tsx')};
import {CopilotMoreMenu} from ${source('studio/electron/renderer/CopilotMoreMenu.tsx')};
import {CopilotComposerToolbar} from ${source('studio/electron/renderer/CopilotComposerToolbar.tsx')};
import {selectCopilotModel} from ${source('studio/electron/copilot-model-selection.ts')};
import ${source('studio/electron/renderer/styles.css')};
const models = [
 {model:'fixture:current',displayName:'Current',supportedReasoningEfforts:[{reasoningEffort:'high'}],defaultReasoningEffort:'high'},
 {model:'fixture:next',displayName:'Long model display name '.repeat(10),supportedReasoningEfforts:[{reasoningEffort:'low'}],defaultReasoningEffort:'low'},
];
function Fixture() {
 const [mode,setMode]=useState('agent');
 const [state,setState]=useState({projectRoot:'fixture-project',threadId:'fixture-thread',permission:'on-request',account:{type:'apiKey'},model:'fixture:current',reasoningEffort:'high',models,
  modelCatalog:{status:'fresh',fetchedAt:1000,models,revision:1},
  activeTurn:{status:'inProgress',requestSelection:{model:'fixture:current',effort:'high',catalogRevision:1}}});
 window.fixturePatch = patch => setState(current=>({...current,...patch}));
 window.fixtureState = state;
 window.aiGameStudio={codex:{
 setPermission: async permission => {window.nativePermissionCalls=(window.nativePermissionCalls||0)+1;setState(current=>({...current,permission}));return {ok:true};},
  setModel: async model => {setState(current=>({...current,...selectCopilotModel(models,model,current.reasoningEffort)}));return {ok:true};},
  setReasoningEffort: async reasoningEffort => {setState(current=>({...current,reasoningEffort}));return {ok:true};},
  refreshModels: async mode => {window.refreshCalls=(window.refreshCalls||0)+1;(window.refreshModes??=[]).push(mode);if(window.deferRefresh)return await new Promise(resolve=>{window.releaseRefresh=resolve;});if(window.refreshSucceeds)return {ok:true};return {ok:false,error:{message:'fixture catalog temporarily offline'}};}
 }};
 return <main style={{width:'min(340px, 100vw)',height:'100vh'}}><div className="right-content copilot-content" style={{height:"100%"}}><header><span>Copilot</span><CopilotMoreMenu onSettings={()=>{window.settingsOpened=true;}} onLogout={()=>{window.loggedOut=true;}}/></header>{state.approvalFixture && <CopilotApprovalQueue items={(state.approvalIds??['command','change','unsupported']).map(id=>({id,title:id==='change'?'修改港口场景':id==='command'?'运行项目检查':'工具表单',scope:'影响范围：scenes/main.game.json',warning:'逐项授权，不改变项目权限',canAccept:id!=='unsupported',requiresReason:id==='change',details:<p>操作详情</p>,decide:async(accept,reason)=>{window.approvalCalls=(window.approvalCalls||0)+1;if(window.approvalDefer)await new Promise(resolve=>window.releaseApproval=resolve);if(window.approvalFail)throw new Error('fixture approval failed');window.lastApproval={id,accept,reason};setState(current=>({...current,approvalIds:(current.approvalIds??['command','change','unsupported']).filter(candidate=>candidate!==id)}));}}))} onResolved={message=>(window.approvalReceipts??=[]).push(message)}/>}<div className="copilot-composer"><textarea placeholder="描述要完成的任务…"/><CopilotComposerToolbar codex={state} mode={mode} onModeChange={setMode} goalEnabled={true} sendDisabled={false} onSend={()=>{window.sent=true;}} onStop={()=>{window.stopped=true;}}/></div></div></main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`,
);
await build({
  configFile: false,
  root: temporary,
  base: './',
  plugins: [react()],
  logLevel: 'warn',
  build: { outDir: join(temporary, 'dist'), emptyOutDir: true },
});
writeFileSync(
  join(temporary, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(temporary, 'user-data'))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const window=new BrowserWindow({width:960,height:640,show:false,webPreferences:{contextIsolation:true,nodeIntegration:false}});
 const evaluate=async code=>{try{return await window.webContents.executeJavaScript(code);}catch(error){throw new Error('Renderer evaluation failed: '+code.slice(0,500),{cause:error});}};
 try {
  await window.loadFile(${JSON.stringify(join(temporary, 'dist', 'index.html'))});
  // Hidden journeys need document focus without focusing an OS window.
  window.webContents.debugger.attach('1.3');
  await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
  for(let i=0;i<100;i++){if(await evaluate('!!document.querySelector("[data-copilot-model-controls]")'))break;await delay(50);}
  const results=[];
  for(const zoom of [1,1.5]) {
    window.webContents.setZoomFactor(zoom);await delay(200);
    await evaluate('document.querySelector("[aria-label=更多设置]").click()');await delay(50);
    const menu=await evaluate('(()=>{const m=document.querySelector("[role=menu]");const r=m.getBoundingClientRect();return {labels:[...m.querySelectorAll("button")].map(b=>b.textContent),font:getComputedStyle(m.querySelector("button")).fontSize,bg:getComputedStyle(m).backgroundColor,inside:r.left>=0&&r.right<=innerWidth,focused:document.activeElement.textContent};})()');
    await delay(250);
    assert.equal(await evaluate('(()=>{const b=document.querySelector("[role=menuitem]");const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()'),true);
    fs.writeFileSync(${JSON.stringify(evidence)}+'/menu-'+zoom+'.png',(await window.webContents.capturePage()).toPNG());
    assert.deepEqual(menu.labels,['打开 Agent 设置','退出 Codex 登录']);assert.equal(menu.font,'10px');assert.equal(menu.bg,'rgb(17, 23, 33)');assert(menu.inside);assert.equal(menu.focused,'打开 Agent 设置');
    await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true}))');
    assert.equal(await evaluate('document.activeElement.textContent'),'退出 Codex 登录');
    await evaluate('document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))');
    assert.equal(await evaluate('!!document.querySelector("[role=menu]")'),false);
    assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'更多设置');
    await evaluate('document.querySelector("[aria-label=更多设置]").click()');await delay(30);
    await evaluate('document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await delay(30);
    assert.equal(await evaluate('!!document.querySelector("[role=menu]")'),false);
  }
  for(const index of [0,1]) {
    await evaluate('document.querySelector("[aria-label=更多设置]").click()');await delay(30);
    await evaluate('document.querySelectorAll("[role=menuitem]")['+index+'].click()');await delay(30);
    assert.equal(await evaluate('!!document.querySelector("[role=menu]")'),false);
  }
  assert.equal(await evaluate('window.settingsOpened && window.loggedOut'),true);

  assert.equal(await evaluate('document.body.textContent.includes("Codex 可能缓存") || document.body.textContent.includes("目录已读取") || !!document.querySelector(".copilot-catalog-details button")'),false,'composer omits catalog diagnostics and manual refresh');
  await evaluate('document.querySelector("select").focus()');await delay(50);
  assert.equal(await evaluate('window.refreshModes.at(-1)'),'manual','first model opening reads immediately');
  await evaluate('document.querySelector("select").blur();document.querySelector("select").focus()');await delay(50);
  assert.equal(await evaluate('window.refreshModes.at(-1)'),'if-stale','subsequent opening uses freshness policy');
  await evaluate('window.dispatchEvent(new Event("focus"))');await delay(50);
  assert.equal(await evaluate('window.refreshModes.at(-1)'),'if-stale','foreground uses freshness policy');
  for(const zoom of [1,1.5]){
   window.webContents.setZoomFactor(zoom);await delay(150);
   const geometry=await evaluate(${JSON.stringify(`(() => {
    const el = document.querySelector('[data-copilot-model-controls]');
    const note = el.querySelector('select');
    return {
      width: el.clientWidth,
      scrollWidth: el.scrollWidth,
      note: note.title,
      font: getComputedStyle(note).fontSize,
      controls: [...el.querySelectorAll('select')].map((e) => ({
        width: e.getBoundingClientRect().width,
        label: e.getAttribute('aria-label'),
      })),
    };
  })()`)});
   assert.ok(geometry.note.includes('fixture:current · high'));
   assert.ok(geometry.scrollWidth<=geometry.width+1,JSON.stringify(geometry));
   assert.ok(geometry.controls.every(control=>control.width>=28),JSON.stringify(geometry));
   assert.equal(await evaluate('!!document.querySelector(".copilot-composer details")'),false,'composer has no more disclosure');
   results.push({zoom,...geometry});
   await evaluate(${JSON.stringify(`(() => {
    const select = document.querySelector('[aria-label="Copilot 模型"]');
    select.value = 'fixture:next';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)});
   await delay(80);
   assert.equal(await evaluate('window.fixtureState.model'),'fixture:next');
   assert.equal(await evaluate('window.fixtureState.reasoningEffort'),'low');
   assert.ok((await evaluate('document.querySelector("select").title')).includes('fixture:current · high'));
   await evaluate('document.querySelector("select").blur(); document.querySelector("select").focus()');
   assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'Copilot 模型');
   await evaluate(' document.querySelector("select").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
   await delay(50);
   assert.ok((await evaluate('document.body.textContent')).includes('fixture catalog temporarily offline'), JSON.stringify(await evaluate('({zoom:devicePixelRatio,calls:window.refreshCalls,text:document.body.textContent})')));
   assert.equal(await evaluate('window.fixtureState.model'),'fixture:next');
   fs.writeFileSync(${JSON.stringify(evidence)}+'/controls-'+zoom+'.png',(await window.webContents.capturePage()).toPNG());
  }
  await evaluate('window.refreshSucceeds=true;document.querySelector("select").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await delay(50);
  for (const zoom of [1, 1.5]) {
   window.webContents.setZoomFactor(zoom);
   for (const width of [260,340,520]) {
    await evaluate('document.querySelector("main").style.width="'+width+'px"');await delay(50);
    const row=await evaluate(\`(()=>{
      const footer=document.querySelector('.copilot-composer-toolbar');
      const box=footer.getBoundingClientRect();
      const selects=[...footer.querySelectorAll('select')];
      return {width:box.width, height:box.height, noOverflow:footer.scrollWidth<=footer.clientWidth+1,
        afterInput:box.top>=document.querySelector('textarea').getBoundingClientRect().bottom,
        controls:selects.map(e=>{const r=e.getBoundingClientRect();return {top:r.top,width:r.width,font:parseFloat(getComputedStyle(e).fontSize),icon:getComputedStyle(e.parentElement.querySelector('svg')).display,title:e.title};})};
    })()\`);
    assert(row.noOverflow && row.afterInput,JSON.stringify(row));
    assert.equal(row.controls.length,4);
    assert(row.controls.every(e=>Math.abs(e.top-row.controls[0].top)<1),JSON.stringify(row));
    assert(row.controls.every(e=>width<440 ? e.width===28 && e.font===0 && e.icon!=='none' : e.font===9 && e.icon==='none'),JSON.stringify(row));
    assert(row.controls.every(e=>e.title.length>0));
    await evaluate('document.querySelector(".composer-mode select").focus()');
    assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'),'Copilot 模式');
    fs.writeFileSync(${JSON.stringify(evidence)}+'/toolbar-'+width+'-'+zoom+'.png',(await window.webContents.capturePage()).toPNG());
    results.push({zoom,requestedWidth:width,toolbar:row});
   }
  }
  await evaluate('document.querySelector("main").style.width="340px"');
  for (const zoom of [1, 1.5]) {
   window.webContents.setZoomFactor(zoom);
   await evaluate('window.fixturePatch({goal:{status:"active"},activeTurn:null})');await delay(80);
   assert.equal(await evaluate('[...document.querySelectorAll("[data-copilot-model-controls] select")].every(e=>e.disabled)'),true,'active Goal locks between automatic turns');
   const lock=await evaluate('(()=>{const e=document.querySelector("select");return {text:e.title};})()');
   assert.ok(lock.text.includes('不会自动暂停'));

   await evaluate('window.fixturePatch({goal:{status:"paused"},activeTurn:{status:"inProgress"}})');await delay(50);
   assert.equal(await evaluate('document.querySelector("select").disabled'),true,'paused Goal still has a running turn');
   await evaluate('window.fixturePatch({activeTurn:{status:"completed"}})');await delay(50);
   assert.equal(await evaluate('document.querySelector("select").disabled'),false,'idle paused Goal can select before explicit resume');
  }
  await evaluate('window.fixturePatch({goal:null,activeTurn:{status:"completed"}})');await delay(50);
  assert.equal(await evaluate('!!document.querySelector("[data-copilot-running-selection]")'),false);
  await evaluate('window.fixturePatch({activeTurn:{status:"inProgress"}})');await delay(50);
  assert.ok((await evaluate('document.querySelector("select").title')).includes('未记录'));
  await evaluate('window.deferRefresh=true;  document.querySelector("select").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');
  await delay(50);
  assert.equal(await evaluate('typeof window.releaseRefresh'),'function');
  const countWhileBusy=await evaluate('window.refreshCalls');
  await evaluate('window.dispatchEvent(new Event("focus"));document.querySelector("select").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await delay(30);
  assert.equal(await evaluate('window.refreshCalls'),countWhileBusy,'pending refresh is single-flight across triggers');
  await evaluate('window.releaseOldRefresh=window.releaseRefresh; void 0');
  await evaluate('window.fixturePatch({account:{type:"apiKey"},modelCatalog:{...window.fixtureState.modelCatalog,epoch:2,status:"fresh"}})');
  await delay(50);
  await evaluate('document.querySelector("select").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}))');await delay(50);
  await evaluate('window.releaseOldRefresh({ok:false,error:{message:"old account request failed"}})');
  await delay(50);
  assert.equal(await evaluate('document.body.textContent.includes("old account request failed")'),false,'late account error must not overlay new catalog');
  await evaluate('window.releaseRefresh({ok:true})');await delay(50);
  await evaluate('window.deferRefresh=false;window.fixturePatch({account:null,models:[],modelCatalog:{status:"unauthenticated",epoch:3}})');await delay(50);
  const loggedOutCount=await evaluate('window.refreshCalls');
  await evaluate('window.dispatchEvent(new Event("focus"))');await delay(30);
  assert.equal(await evaluate('window.refreshCalls'),loggedOutCount,'logged-out foreground does not refresh');
  assert.equal(await evaluate('document.querySelector("select").disabled'),true);
  await evaluate('window.fixturePatch({account:{type:"apiKey"},activeTurn:null,goal:null})');await delay(50);
  assert.deepEqual(await evaluate('[...document.querySelector(".composer-permission select").options].map(o=>o.textContent)'),['请求批准','自动审批','完全访问']);
  await evaluate('(()=>{const e=document.querySelector(".composer-permission select");e.value="auto-review";e.dispatchEvent(new Event("change",{bubbles:true}));})()');await delay(50);
  assert.equal(await evaluate('window.fixtureState.permission'),'auto-review');assert.equal(await evaluate('window.nativePermissionCalls'),1);
  await evaluate('window.fixturePatch({approvalFixture:true});window.approvalDefer=true');await delay(100);
  for(const zoom of [1,1.5]){
    window.webContents.setZoomFactor(zoom);await delay(200);
    const geometry=await evaluate('(()=>{const q=document.querySelector(".copilot-approval-queue");const r=q.getBoundingClientRect();const l=q.querySelector(".copilot-approval-list");return {height:r.height,width:r.width,scroll:l.scrollHeight>l.clientHeight,overflow:q.scrollWidth>q.clientWidth,font:getComputedStyle(q).fontSize};})()');
    assert(geometry.height<=260 && geometry.height>=90 && geometry.scroll && !geometry.overflow,JSON.stringify(geometry));assert.equal(geometry.font,'10px');
    fs.writeFileSync(${JSON.stringify(evidence)}+'/approvals-'+zoom+'.png',(await window.webContents.capturePage()).toPNG());
  }
  await evaluate('document.querySelectorAll("[data-approval-id=command] footer button")[1].click();document.querySelectorAll("[data-approval-id=command] footer button")[1].click()');await delay(30);
  assert.equal(await evaluate('window.approvalCalls'),1,'duplicate approval is single-flight');
  await evaluate('window.approvalFail=true;window.releaseApproval()');await delay(50);
  assert.equal(await evaluate('document.querySelector(".copilot-approval-queue [role=alert]").textContent'),'fixture approval failed');
  await evaluate('window.approvalFail=false;window.approvalDefer=false;document.querySelectorAll("[data-approval-id=command] footer button")[1].click()');await delay(50);
  assert.equal(await evaluate('!!document.querySelector("[data-approval-id=command]")'),false);
  await evaluate('document.querySelector("[data-approval-id=change] footer button").click()');await delay(30);
  assert.equal(await evaluate('document.querySelector("[data-approval-id=change] footer button").disabled'),true,'rejection requires feedback');
  await evaluate('(()=>{const e=document.querySelector("[aria-label=拒绝原因]");Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(e,"修正灯塔位置");e.dispatchEvent(new Event("input",{bubbles:true}));})()');await delay(30);
  await evaluate('document.querySelector("[data-approval-id=change] footer button").click()');await delay(50);
  assert.deepEqual(await evaluate('window.lastApproval'),{id:'change',accept:false,reason:'修正灯塔位置'});
  assert.equal(await evaluate('document.querySelectorAll("[data-approval-id=unsupported] footer button")[1].disabled'),true,'unsupported form cannot be approved');
  await evaluate('document.querySelector("[data-approval-id=unsupported] footer button").click()');await delay(50);
  assert.equal(await evaluate('!!document.querySelector(".copilot-approval-queue")'),false,'empty queue disappears');
  assert.equal(await evaluate('window.approvalReceipts.length'),3);
  console.log('[p38-model-controls] '+JSON.stringify({result:'passed',results,scope:'real Electron production component with fixture IPC; not live account or full Workbench attachment flow'}));
  window.destroy();app.exit(0);
 } catch(error){console.error(error);window.destroy();app.exit(1);}
});
`,
);
const result = spawnSync(
  electronPath as unknown as string,
  [join(temporary, 'runner.cjs')],
  { cwd: repository, encoding: 'utf8', windowsHide: true, timeout: 60_000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
assert.match(result.stdout, /\[p38-model-controls\]/);
console.log(result.stdout);
console.log(JSON.stringify({ evidence }));
