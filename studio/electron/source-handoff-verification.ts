import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { BrowserWindow } from 'electron';
import { runtimeProjectRevision } from '../runtime-host/runtime-input-log.ts';

/** Isolated development gate: ordinary Workbench, Monaco, IPC and native processes. */
export async function verifySourceHandoff(window: BrowserWindow, output: string) {
  const root=process.env.AIGAME_STUDIO_R9_GATE_PROJECT!;
  const path='handoff.txt', disk=join(root,path), cases:unknown[]=[];
  const evaluate=<T>(s:string):Promise<T>=>window.webContents.executeJavaScript(s);
  const wait=async(s:string,label:string,ms=60000)=>{
    writeFileSync(join(output,'progress.json'),JSON.stringify({label,at:new Date().toISOString(),completed:cases},null,2));
    const deadline=Date.now()+ms;
    while(!await evaluate<boolean>(s)) {
      if(Date.now()>deadline) {
        writeFileSync(join(output,'failure.txt'),await evaluate<string>('document.body.innerText'));
        writeFileSync(join(output,'failure.png'),(await window.webContents.capturePage()).toPNG());
        throw Error(label);
      }
      await delay(40);
    }
  };
  const click=async(selector:string)=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const choice=async(text:string)=>{
    await wait('!!document.querySelector("#source-handoff-title")','source dialog missing');
    await evaluate(`Array.from(document.querySelectorAll('.studio-text-dialog button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`);
  };
  const status=async()=>{
    const deadline=Date.now()+90000;
    for(;;){
      const result=await evaluate<{ok:boolean;error?:{code:string};value:{status:string;projectRevision:string;processRetired:boolean;error:string}}>(
        `window.aiGameStudio.workspace.nativePreview(${JSON.stringify(root)},'player.preview.status')`);
      if(result.ok || result.error?.code!=='NATIVE_PREVIEW_BRIDGE_BUSY')return result;
      assert(Date.now()<deadline,'ordinary control bridge did not settle');await delay(100);
    }
  };
  const running=async()=>{
    // Observe the normal renderer first; a competing IPC poll would race its launch command.
    await wait(`document.querySelector('.titlebar-run button[title="暂停"]')?.disabled === false`,'ordinary launch did not reach running',90000);
    const r=await status();assert(r.ok,JSON.stringify(r));assert.equal(r.value.status,'running');return r.value;
  };
  const stop=async()=>{
    await click('.titlebar-run button[title="停止"]');
    await wait(`document.querySelector('.titlebar-run button[title="停止"]')?.disabled === true`,'ordinary stop did not retire',30000);
    assert((await status()).value.processRetired);
  };
  const edit=async(text:string)=>{
    await click('.activity-bar button[aria-label="资源管理器"]');
    await wait(`!!document.querySelector('.tree-row[title="handoff.txt"]')`,'text entry missing');
    await click('.tree-row[title="handoff.txt"]');
    await wait('!!document.querySelector(".source-editor .monaco-editor textarea")','editor missing');
    await delay(100); // Let Monaco attach its input handlers after switching tool documents.
    await evaluate(`document.querySelector('.source-editor .monaco-editor textarea').focus()`);
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});
    window.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});
    await delay(40);
    await window.webContents.insertText(text);
    await wait(`document.querySelector('.document-tab.active')?.textContent.includes('●')`,'dirty document missing');
  };
  await wait(`!!document.querySelector('.tree-row[title="handoff.txt"]')`,'file tree missing');
  const wrongProject=await evaluate<{ok:boolean;error:{code:string}}>(`window.aiGameStudio.workspace.execute('project.file.write',{path:'handoff.txt',content:'wrong project'},${JSON.stringify(root+'-other')})`);
  assert(!wrongProject.ok);assert.equal(wrongProject.error.code,'SOURCE_HANDOFF_PROJECT');assert.equal(readFileSync(disk,'utf8'),'base');
  cases.push({name:'stale-project-write-rejected-before-transaction',status:'PASS'});
  await edit('cancelled draft');
  await click('.titlebar-run button[title="运行游戏"]');
  await wait('!!document.querySelector("#source-handoff-title")','source dialog missing');
  await delay(300);
  writeFileSync(join(output,'source-choice.png'),(await window.webContents.capturePage()).toPNG());
  assert(await evaluate<boolean>(`document.activeElement?.textContent === '取消'`),'safe initial focus');
  await choice('取消');await delay(150);assert((await status()).value.processRetired);assert.equal(readFileSync(disk,'utf8'),'base');cases.push({name:'cancel',status:'PASS'});
  await click('.titlebar-run button[title="运行游戏"]');await choice('使用已保存版本');
  let state=await running();assert.equal(state.projectRevision,runtimeProjectRevision(root));assert.equal(readFileSync(disk,'utf8'),'base');
  cases.push({name:'explicit-saved-version',status:'PASS',projectRevision:state.projectRevision});await stop();
  await edit('saved from ordinary Electron');await click('.titlebar-run button[title="运行游戏"]');await choice('保存后继续');
  state=await running();assert.equal(readFileSync(disk,'utf8'),'saved from ordinary Electron');assert.equal(state.projectRevision,runtimeProjectRevision(root));
  cases.push({name:'autosave-off-save-and-run',status:'PASS',projectRevision:state.projectRevision});
  await click('.titlebar-run button[title="暂停"]');await wait(`!!document.querySelector('.titlebar-run button[title="继续游戏"]')`,'pause missing');
  const legacy=await evaluate<{ok:boolean;error:{code:string}}>(`window.aiGameStudio.workspace.execute('runtime.start',{})`);
  assert(!legacy.ok);assert.equal(legacy.error.code,'NATIVE_PREVIEW_OWNS_GAME');
  await edit('restart ordinary source');
  await click('.titlebar-run button[title="重新编译项目脚本并重启原生预览"]');await choice('保存后继续');state=await running();
  assert.equal(state.projectRevision,runtimeProjectRevision(root));assert.equal(readFileSync(disk,'utf8'),'restart ordinary source');cases.push({name:'restart',status:'PASS',projectRevision:state.projectRevision});await stop();

  await edit('conflicting local draft');writeFileSync(disk,'external change');
  await click('.titlebar-run button[title="运行游戏"]');await choice('保存后继续');
  await wait(`document.body.innerText.includes('SOURCE_HANDOFF_') || document.body.innerText.includes('WORKSPACE_BASE_CHANGED')`,'conflict not reported');
  assert((await status()).value.processRetired);assert.equal(readFileSync(disk,'utf8'),'external change');cases.push({name:'external-conflict-no-start',status:'PASS'});
  await wait('!!document.querySelector(".external-conflict-banner button")','watcher conflict missing',20000);
  await click('.external-conflict-banner button');await wait('!document.querySelector(".external-conflict-banner")','reload conflict remains');

  const autosave=async(mode:'off'|'delay')=>{
    await click('.activity-bar button[aria-label="设置"]');
    await evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Studio 设置').click()`);
    await wait(`!!document.querySelector('.settings-editor select option[value="delay"]')`,'autosave setting missing');
    await evaluate(`(()=>{const e=document.querySelector('.settings-editor select option[value="delay"]').parentElement;e.value=${JSON.stringify(mode)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await wait(`document.querySelector('.settings-editor select option[value="delay"]').parentElement.value===${JSON.stringify(mode)}`,'autosave mode not committed');
    await click('.activity-bar button[aria-label="资源管理器"]');
  };
  await autosave('delay');await edit('autosave delay source');
  await click('.titlebar-run button[title="运行游戏"]');await choice('保存后继续');state=await running();
  assert.equal(readFileSync(disk,'utf8'),'autosave delay source');assert.equal(state.projectRevision,runtimeProjectRevision(root));
  cases.push({name:'autosave-delay-save-and-run',status:'PASS',projectRevision:state.projectRevision});await stop();await autosave('off');

  if(!await evaluate(`!!document.querySelector('.tree-row[title="models/handoff.model.json"]')`))
    await click('.tree-row[title="models"]');
  await wait(`!!document.querySelector('.tree-row[title="models/handoff.model.json"]')`,'model tree entry missing');
  await click('.tree-row[title="models/handoff.model.json"]');
  await wait(`document.querySelector('.model-editor')?.dataset.modelStatus==='ready'`,'model editor not ready');
  await click('[data-model-part]');
  const modelEditAndRun=async(value:string)=>{
    await wait(`document.querySelector('[aria-label="位置 X"]')?.disabled===false`,'model transform missing');
    await evaluate(`(()=>{const e=document.querySelector('[aria-label="位置 X"]');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await delay(40);
    await evaluate(`(()=>{document.querySelector('[aria-label="位置 X"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));document.querySelector('.titlebar-run button[title="运行游戏"]').click();})()`);
    await wait(`document.querySelector('#source-handoff-title')?.parentElement.parentElement.textContent.includes('校验尚未完成')`,'ordinary pending validation was not observed');
  };
  await modelEditAndRun('3');await choice('取消');
  await wait(`!document.body.innerText.includes('正在校验修改 · 取消')`,'model validation did not settle');
  assert((await status()).value.processRetired);
  await modelEditAndRun('4');await choice('保存后继续');state=await running();
  const model=JSON.parse(readFileSync(join(root,'models/handoff.model.json'),'utf8'));
  assert.equal(model.parts[0].transform.translation[0],4);assert.equal(state.projectRevision,runtimeProjectRevision(root));
  cases.push({name:'pending-model-cancel-continue-edit-save-run',status:'PASS',projectRevision:state.projectRevision});await stop();

  for(const profile of ['development','release'] as const) {
    await edit('build '+profile);await click('.activity-bar button[aria-label="构建"]');
    await evaluate(`Array.from(document.querySelectorAll('.side-tool button')).find(b=>b.textContent.trim()===${JSON.stringify(profile==='release'?'Release':'Development')}).click()`);
    await choice('保存后继续');
    await wait(`!Array.from(document.querySelectorAll('.side-tool button')).find(b=>b.textContent.trim()===${JSON.stringify(profile==='release'?'Release':'Development')})?.disabled`,'build did not finish',180000);
    const report=await evaluate<{ok:boolean;value:{projectRevision:string;zipSha256:string;outputDirectory:string}}>(`window.aiGameStudio.workspace.builds.readReport(${JSON.stringify(profile)})`);
    assert(report.ok,JSON.stringify(report));assert.equal(readFileSync(disk,'utf8'),'build '+profile);assert.equal(report.value.projectRevision,runtimeProjectRevision(root));
    cases.push({name:profile+'-build',status:'PASS',report:report.value});
  }
  writeFileSync(join(output,'completed.png'),(await window.webContents.capturePage()).toPNG());
  writeFileSync(join(output,'electron-result.json'),JSON.stringify({status:'PASS',cases,limits:['Deterministic delayed-save receipts and typing during save are tested separately with DocumentSession; this GUI run observes real pending model validation and editing after cancellation.','Performance and physical-device qualification independent.']},null,2)+'\n');
}
