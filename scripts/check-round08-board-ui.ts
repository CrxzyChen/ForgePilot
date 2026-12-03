import { evidenceRun, temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import electronPath from 'electron';
import { round08Documents } from '../lib/round08.ts';

const url = process.env.ROUND08_BOARD_URL ?? 'http://localhost:5174';
const working = temporaryFixture('board-ui');
const evidence = evidenceRun('round08-board-ui');
for (const doc of round08Documents) {
  const response = await fetch(`${url}/round08/${doc.file}`);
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
 for(let i=0;i<200;i++){if(await evaluate('!!Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R9 开发文档")'))break;await delay(100);}
 for(let i=0;i<40;i++){await click('R8 历史');await delay(250);if(await evaluate('document.body.innerText.includes("P52-05")'))break;}
 assert(await evaluate('document.body.innerText.includes("P52-05")'));
 assert.equal(await evaluate('document.querySelectorAll("article > button[aria-expanded]").length'),6);
 assert.equal(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R8 产品交付进度").getAttribute("aria-valuenow")'),'100');
 assert.equal(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R8 开发文档").querySelectorAll("a").length'),3);
 assert(await evaluate('Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R8 准备状态与文档").innerText.includes("负责人已验收 · 已闭合")'));
 fs.writeFileSync(${JSON.stringify(join(evidence, 'r8-wide.png'))},(await window.webContents.capturePage()).toPNG());
 for(let i=0;i<100;i++){await click('R7 历史');await delay(100);if(await evaluate('document.body.innerText.includes("ROUND 07")'))break;}
 assert(await evaluate('document.body.innerText.includes("ROUND 07")'));
 assert(await evaluate('document.body.innerText.includes("P41")'));
 await click('R6 历史');await delay(200);
 assert(await evaluate('!!Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R6 外部模型格式支持计划")'));
 await click('R8 历史');await delay(200);
 assert.equal(await evaluate('document.querySelectorAll("article > button[aria-expanded]").length'),6);
 assert.equal(await evaluate('!!Array.from(document.querySelectorAll("[aria-label]")).find(e=>e.getAttribute("aria-label")==="R6 外部模型格式支持计划")'),false);
 window.setSize(960,800);window.webContents.setZoomFactor(1.5);await delay(300);
 assert(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
 fs.writeFileSync(${JSON.stringify(join(evidence, 'r8-narrow.png'))},(await window.webContents.capturePage()).toPNG());
 console.log('PASS R8 rendered board: historical round, 100%, six phases, task IDs, history switching, document links and narrow overflow.');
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
