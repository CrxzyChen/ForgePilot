import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import electronPath from 'electron';
import {
  enginePlan,
  milestones,
  engineDocuments,
  completedTasks,
  tasks,
} from '../lib/engine-product.ts';

const url = process.env.ENGINE_BOARD_URL ?? 'http://localhost:5174';
const base = resolve('artifacts/engine-product-board');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'ui-'));
for (const doc of engineDocuments) {
  const response = await fetch(`${url}/engine-product/${doc.path}`);
  assert.equal(response.status, 200, doc.path);
  assert.equal(await response.text(), readFileSync(doc.path, 'utf8'), doc.path);
}
assert.equal(
  (
    await fetch(
      `${url}/engine-functional/docs/design/ENGINE-FUNCTIONAL-PLAN.json`,
    )
  ).status,
  404,
);
const runner = `
const {app,BrowserWindow,clipboard}=require('electron');
const fs=require('node:fs');const assert=require('node:assert/strict');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});
app.whenReady().then(async()=>{
const window=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{backgroundThrottling:false}});
const cases=[],oldClipboard=await clipboard.readText();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const evaluate=code=>window.webContents.executeJavaScript(code);
const click=label=>evaluate('Array.from(document.querySelectorAll("button")).find(e=>e.textContent.trim()==='+JSON.stringify(label)+').click()');
async function waitFor(code){for(let i=0;i<150;i++){if(await evaluate(code))return;await delay(100);}throw new Error('Timeout '+code);}
try{
await window.loadURL(${JSON.stringify(url)});
await waitFor('!!document.querySelector("nav button") && Object.keys(document.querySelector("nav button")).some(k=>k.startsWith("__reactProps"))');
assert.equal(await evaluate('document.title'),'ForgePilot · 引擎成品开发');
assert(await evaluate('document.body.innerText.includes(${JSON.stringify(`${completedTasks}/${tasks.length}`)}) && !document.body.innerText.includes("33/48")'));
assert.equal(await evaluate('document.querySelectorAll("nav button").length'),${milestones.length});
assert(await evaluate('document.querySelector("h1").textContent === '+JSON.stringify(${JSON.stringify(enginePlan.title)})));
assert(await evaluate('!document.body.innerText.includes("共用调度优先")'));
cases.push('new-default-plan-no-old-round-navigation');
window.webContents.debugger.attach('1.3');
await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
for(const milestone of ${JSON.stringify(milestones.map((m) => ({ id: m.id, title: m.title, task: m.tasks[0]!.id, taskCount: m.tasks.length, acceptance: m.tasks[0]!.acceptance[0]!.id, checked: m.tasks.flatMap((t) => t.acceptance.map((a) => a.status === 'PASS')) })))}){
await evaluate('Array.from(document.querySelectorAll("nav button")).find(e=>e.textContent.includes('+JSON.stringify(milestone.id)+')).click()');
await waitFor('document.querySelector("h2").textContent.includes('+JSON.stringify(milestone.title)+')');
assert.equal(await evaluate('document.querySelectorAll("section[aria-label=当前里程碑] > div > details").length'),milestone.taskCount);
await evaluate('document.querySelector("summary").click()');
assert(await evaluate('document.querySelector("details").open'));
assert(await evaluate('document.body.innerText.includes('+JSON.stringify(milestone.acceptance)+')'));
assert(await evaluate('Array.from(document.querySelectorAll("input[type=checkbox]")).every(e=>e.disabled)'));
assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("input[type=checkbox]")).map(e=>e.checked)'), milestone.checked);
await evaluate('document.querySelector("summary").focus()');
await window.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:String.fromCharCode(13)});
await window.webContents.debugger.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await delay(80);
assert.equal(await evaluate('document.querySelector("details").open'),false);
cases.push(milestone.id+'-task-details-readonly-checklist-keyboard');
}
// Exercise real historical text records without rewriting the plan data.
for(const item of ${JSON.stringify(milestones.flatMap(m => m.tasks.filter(t => typeof t.implementation === 'string').map(t => ({milestone:m.id,task:t.id,text:t.implementation}))))}){
await evaluate('Array.from(document.querySelectorAll("nav button")).find(e=>e.textContent.includes('+JSON.stringify(item.milestone)+')).click()');
await waitFor('document.querySelector("h2").textContent.includes('+JSON.stringify(item.milestone)+')');
await evaluate('Array.from(document.querySelectorAll("details")).find(e=>e.querySelector("summary").textContent.includes('+JSON.stringify(item.task)+')).open=true');
assert(await evaluate('document.body.innerText.includes('+JSON.stringify(item.text)+')'));
cases.push(item.task+'-historical-text-implementation-visible');
}
// The empty filter fixture is an actually unfinished milestone, independent of the latest delivery.
await evaluate('Array.from(document.querySelectorAll("nav button")).find(e=>e.textContent.includes('+JSON.stringify(${JSON.stringify(milestones.find(m=>m.tasks.every(t=>t.status!=='DONE'))!.id)})+')).click()');
await waitFor('document.querySelector("h2").textContent.includes('+JSON.stringify(${JSON.stringify(milestones.find(m=>m.tasks.every(t=>t.status!=='DONE'))!.id)})+')');
await click('已验收');await waitFor('document.body.innerText.includes("还没有已验收任务")');
await click('待完成');await waitFor('!!document.querySelector("details")');
cases.push('filter-empty-and-recovery');
await click('复制状态');await waitFor('document.body.innerText.includes("已复制")');
assert((await clipboard.readText()).includes('engine-product-development/1'));assert(!(await clipboard.readText()).includes('33/48'));
cases.push('copy-current-plan');
await evaluate('Object.defineProperty(navigator.clipboard,"writeText",{configurable:true,value:()=>Promise.reject(new Error("test rejection"))})');
await click('已复制');await waitFor('!!document.querySelector("[role=alert]")');
assert(await evaluate('document.querySelector("[role=alert]").innerText.includes("复制失败")'));
await evaluate('delete navigator.clipboard.writeText');await click('复制状态');await waitFor('!document.querySelector("[role=alert]")');
cases.push('clipboard-error-and-retry');
await evaluate('document.querySelector("nav button").click()');await waitFor('document.querySelector("h2").textContent.includes('+JSON.stringify(${JSON.stringify(milestones[0]!.id)})+')');
for (const item of ${JSON.stringify(milestones[0]!.tasks.flatMap((task) => typeof task.implementation === 'object' ? task.implementation.remaining : []))}) {
assert(await evaluate('document.body.textContent.includes('+JSON.stringify(item)+')'));
}
assert.equal(await evaluate('document.querySelectorAll("input[type=checkbox]:checked").length'), ${JSON.stringify(milestones[0]!.tasks.flatMap((task) => task.acceptance).filter((a) => a.status === 'PASS').length)});
cases.push('accepted-criteria-and-any-partial-work-match-current-plan');
// Capture the default document after navigation checks; hidden-window paints may lag transitions.
await window.loadURL(${JSON.stringify(url)});
await waitFor('!!document.querySelector("nav button") && Object.keys(document.querySelector("nav button")).some(k=>k.startsWith("__reactProps"))');
assert(await evaluate('document.querySelector("h2").textContent.includes('+JSON.stringify(${JSON.stringify(milestones[0]!.id)})+')'));
await evaluate('document.querySelector("summary").click()');await delay(300);
fs.writeFileSync(${JSON.stringify(join(output, 'wide.png'))},(await window.webContents.capturePage()).toPNG());
for(const config of [{w:960,h:850,z:1.5,name:'zoom'},{w:400,h:850,z:1,name:'narrow'}]){
window.setSize(config.w,config.h);window.webContents.setZoomFactor(config.z);await delay(300);
assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
fs.writeFileSync(${JSON.stringify(output)}+'/'+config.name+'.png',(await window.webContents.capturePage()).toPNG());
}
const style=await evaluate('(()=>{const b=document.querySelector("nav button");b.focus();const s=getComputedStyle(b);return {background:getComputedStyle(document.querySelector("main")).backgroundColor,height:b.getBoundingClientRect().height,focused:document.activeElement===b};})()');
assert.notEqual(style.background,'rgb(255, 255, 255)');assert(style.height>=34);assert(style.focused);
cases.push('wide-zoom-narrow-theme-focus-geometry');
assert.equal(await evaluate('document.querySelectorAll("footer a").length'),${engineDocuments.length});
fs.writeFileSync(${JSON.stringify(join(output, 'ui-result.json'))},JSON.stringify({status:'PASS',cases,failures:[],skips:[],style},null,2));
await clipboard.writeText(oldClipboard);window.destroy();app.exit(0);
}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'ui-result.json'))},JSON.stringify({status:'FAIL',cases,failures:[String(error)],skips:[]},null,2));console.error(error);await clipboard.writeText(oldClipboard);window.destroy();app.exit(1);}
});
`;
writeFileSync(join(output, 'runner.cjs'), runner);
const result = spawnSync(
  electronPath as unknown as string,
  [join(output, 'runner.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
const paths = [
  'app/page.tsx',
  'app/layout.tsx',
  'components/engine-development-panel.tsx',
  'lib/roadmap.ts',
  'lib/engine-product.ts',
  'docs/development/ENGINE-PLAN.json',
  'scripts/check-engine-board-ui.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      identity: enginePlan.identity,
      status: result.status === 0 ? 'PASS' : 'FAIL',
      scope: 'BOARD_ONLY',
      hashes: Object.fromEntries(
        paths.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
      documents: engineDocuments.length,
      stdout: result.stdout,
      stderr: result.stderr,
    },
    null,
    2,
  ) + '\n',
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log('PASS current engine board; screenshots and results:', output);
