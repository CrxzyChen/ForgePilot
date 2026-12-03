import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electronPath from 'electron';
import { round09Phases, round09Documents, round09Meta } from '../lib/round09.ts';

const currentPhase =
  round09Phases.find((p) => p.status === 'active') ?? round09Phases.at(-1);
assert(currentPhase, 'R9 must contain a phase');
const progress = Math.round(
  (round09Phases.flatMap((p) => p.tasks).filter((t) => t.done).length * 100) /
    30,
);
const url = process.env.ROUND09_BOARD_URL ?? 'http://localhost:5174';
const working = temporaryFixture('board-ui');
const evidence = evidenceRun('round09-board-ui');
for (const doc of round09Documents) {
  const response = await fetch(`${url}/round09/${doc.file}`);
  assert.equal(response.status, 200, doc.file);
  assert.equal(await response.text(), readFileSync(doc.file, 'utf8'));
}
writeFileSync(
  join(working, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron');const fs=require('node:fs');const assert=require('node:assert/strict');
app.setPath('userData',${JSON.stringify(join(working, 'user-data'))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const window=new BrowserWindow({width:1440,height:1000,show:false,webPreferences:{backgroundThrottling:false}});
 const evaluate=async code=>{try{return await window.webContents.executeJavaScript(code);}catch(e){throw new Error(code,{cause:e});}};
 const click=label=>evaluate('Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==='+JSON.stringify(label)+').click()');
 try{
 await window.loadURL(${JSON.stringify(url)});
 for(let i=0;i<100;i++){if(await evaluate('Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="R9 历史")'))break;await delay(100);}
 for(let i=0;i<100;i++){await click('R9 历史');await delay(100);if(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).some(e=>e.getAttribute("aria-label")==="R9 开发文档")'))break;}
 for(let i=0;i<200;i++){if(await evaluate('!!Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R9 开发文档")'))break;await delay(100);}
 assert(await evaluate('document.body.innerText.includes("${currentPhase.code}-01")'));
 assert.equal(await evaluate('document.querySelectorAll("article > button[aria-expanded]").length'),6);
 assert.equal(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R9 产品交付进度").getAttribute("aria-valuenow")'),${JSON.stringify(String(progress))});
 assert.equal(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R9 开发文档").querySelectorAll("a").length'),3);
 assert(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R9 准备状态与文档").innerText.includes("${round09Meta.ownerAccepted ? '负责人已验收 · 已闭合' : '整改施工中 · 未验收'}")'));
 await delay(500);
 for(const code of ['P53','P54','P55','P56','P57','P58']){
 for(let attempt=0;attempt<40;attempt++){
 if(await evaluate('document.body.innerText.includes('+JSON.stringify(code+'-05')+')'))break;
 await evaluate('Array.from(document.querySelectorAll("article > button[aria-expanded]")).find(b=>b.textContent.includes('+JSON.stringify(code)+') && b.getAttribute("aria-expanded")==="false")?.click()');await delay(250);
 }
 assert(await evaluate('document.body.innerText.includes('+JSON.stringify(code+'-05')+')'),code);
 }
 await evaluate('Array.from(document.querySelectorAll("article > button[aria-expanded]")).find(b=>b.textContent.includes("P53")).click()');await delay(100);
 fs.writeFileSync(${JSON.stringify(join(evidence, 'r9-wide.png'))},(await window.webContents.capturePage()).toPNG());
 for(let i=0;i<100;i++){await click('R7 历史');await delay(100);if(await evaluate('document.body.innerText.includes("ROUND 07")'))break;}
 assert(await evaluate('document.body.innerText.includes("ROUND 07")'));
 assert(await evaluate('document.body.innerText.includes("P41")'));
 await click('R6 历史');await delay(200);
 assert(await evaluate('!!Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R6 外部模型格式支持计划")'));
 await click('R8 历史');await delay(200);
 assert.equal(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R8 产品交付进度").getAttribute("aria-valuenow")'),'100');
 await click('R9 历史');await delay(200);
 assert(await evaluate('document.body.innerText.includes("固定 6 阶段")'));
 assert(await evaluate('document.body.innerText.includes("3D 计算归底层")'));
 assert.equal(await evaluate('document.querySelectorAll("article > button[aria-expanded]").length'),6);
 assert.equal(await evaluate('!!Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R6 外部模型格式支持计划")'),false);
 window.setSize(960,800);window.webContents.setZoomFactor(1.5);await delay(300);
 assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
 fs.writeFileSync(${JSON.stringify(join(evidence, 'r9-narrow.png'))},(await window.webContents.capturePage()).toPNG());
 console.log('PASS R9 rendered board: default round, data-matched progress, six phases, task IDs, history switching, document links and narrow overflow.');
 window.destroy();app.exit(0);
 }catch(e){console.error(e);window.destroy();app.exit(1);}
});
`,
);
const result = spawnSync(
  electronPath as unknown as string,
  [join(working, 'runner.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(result.stdout, evidence);
