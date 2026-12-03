import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { app } from 'electron';
const base=resolve('artifacts/engine-product/N14/02-character-authoring'),out=join(base,process.argv[3]??'review-layout-01'),root=join(out,'project');
mkdirSync(out,{recursive:true});cpSync(join(base,'electron-p5F6zz/project'),root,{recursive:true});
const prior=JSON.parse(readFileSync(join(base,'electron-p5F6zz/result.json'),'utf8'));
process.env.AIGAME_STUDIO_ROOT=resolve('.');process.env.AIGAME_STUDIO_USER_DATA=join(out,'profile');process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win,started=false;const report={status:'RUNNING',cases:[]};
const js=code=>win.webContents.executeJavaScript(code);
async function wait(code){const end=performance.now()+180000;while(performance.now()<end){if(await js(code))return;const e=await js('document.querySelector(".change-review-error")?.textContent');if(e)throw Error(e);await delay(100);}throw Error('WAIT '+code);}
async function run(){if(started)return;started=true;
try{
 await wait('!!document.querySelector(".ide-workspace")');
 await js(`void window.aiGameStudio.workspace.changeSets.requestApproval(${JSON.stringify(prior.proposal.id)})`);
 await wait('!!document.querySelector(".complete-change-review nav button[title]")');
 const path=prior.proposal.files.find(f=>f.path.endsWith('.model.json')).path;
 await js(`Array.from(document.querySelectorAll('.complete-change-review nav button')).find(b=>b.title===${JSON.stringify(path)}).click()`);
 await wait('!!document.querySelector(".paged-change-text")');
 for(const [width,height,zoom] of [[1440,920,1],[960,640,1],[1440,920,1.5]]){
  win.setSize(width,height);win.webContents.setZoomFactor(zoom);await delay(150);
  const layout=await js(`(()=>{const q=s=>document.querySelector(s),b=q('.complete-change-review [data-review-action="confirm"]'),a=q('.complete-change-review [data-review-action="approve"]'),d=q('.complete-change-review'),r=d.getBoundingClientRect(),p=q('.paged-change-text textarea').getBoundingClientRect();return {width:innerWidth,height:innerHeight,dialog:{left:r.left,right:r.right,top:r.top,bottom:r.bottom},page:{width:p.width,height:p.height},confirmDisabled:b.disabled,approveDisabled:a.disabled,rootOverflow:document.documentElement.scrollWidth>innerWidth+1};})()`);
  assert(layout.confirmDisabled&&layout.approveDisabled);assert(!layout.rootOverflow);assert(layout.dialog.left>=-1&&layout.dialog.right<=layout.width+1&&layout.dialog.top>=-1&&layout.dialog.bottom<=layout.height+1);assert(layout.page.width>100&&layout.page.height>60);
  report.cases.push({width,height,zoom,layout});writeFileSync(join(out,`page-${width}-${zoom}.png`),(await win.webContents.capturePage()).toPNG());
 }
 await js('Array.from(document.querySelectorAll(".paged-change-text button")).find(b=>b.textContent==="下一页").click()');await delay(80);
 assert(await js('document.querySelector(\'.complete-change-review [data-review-action="confirm"]\').disabled'));
 for(;;){const next=await js('(()=>{const b=Array.from(document.querySelectorAll(".paged-change-text button")).find(b=>b.textContent==="下一页");if(b.disabled)return false;b.click();return true;})()');if(!next)break;await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');}
 await wait('!document.querySelector(\'.complete-change-review [data-review-action="confirm"]\').disabled');
 assert(await js('document.querySelector(\'.complete-change-review [data-review-action="approve"]\').disabled'));
 report.allPagesRequired=true;
 await js('document.querySelector(\'[aria-label="取消完整审阅"]\').click()');await wait('!document.querySelector(".complete-change-review")');
 const change=JSON.parse(readFileSync(join(root,'.aigame/local/changes',prior.proposal.id.replace(':','_')+'.json'),'utf8'));assert.equal(change.status,'awaitingApproval');assert.equal(change.approval,null);report.cancelPreservedPending=true;report.status='PASS';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);}finally{writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));win?.destroy();app.exit(report.status==='PASS'?0:1);}}
app.on('browser-window-created',(_e,w)=>{if(win)return;win=w;win.setSize(1440,920);win.webContents.once('did-finish-load',()=>{win.show();void run();});});
await import(pathToFileURL(process.argv[2]??join(base,'electron-AvYfQM/app/dist/electron/main/main.js')).href);
