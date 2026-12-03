import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { app } from 'electron';
const {out,root,appRoot,mainEntry}=JSON.parse(readFileSync(process.argv[2],'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;
process.env.AIGAME_STUDIO_USER_DATA=join(out,'profile');
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
const report={status:'RUNNING',root,cases:[]};let win,started=false;
const js=code=>win.webContents.executeJavaScript(code);
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));
const snap=async name=>writeFileSync(join(out,name+'.png'),(await win.webContents.capturePage()).toPNG());
async function wait(expression,ms=200000){
 const end=performance.now()+ms;
 while(performance.now()<end){if(await js(expression))return;
  const error=await js('document.querySelector("dialog .inline-error, .change-review-error")?.textContent');if(error)throw Error(error);
  await delay(150);
 }
 throw Error('WAIT_FAILED '+expression+'\n'+await js('document.body.innerText'));
}
async function click(text,scope='dialog'){
 const expression=`Array.from(document.querySelectorAll(${JSON.stringify(scope+' button')})).find(b=>b.textContent.trim()===${JSON.stringify(text)}&&!b.disabled)`;
 await wait(`!!(${expression})`);await js(`${expression}.click()`);
}
async function select(label,value){await js(`(()=>{const e=document.querySelector('[aria-label="${label}"]');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);}
async function run(){if(started)return;started=true;
 try{
  await wait('!!document.querySelector(".ide-workspace")',90000);
  await js('document.querySelector(\'[aria-label="导入动画 GLB"]\').click()');
  await wait('!!document.querySelector("dialog[open]")');
  assert.equal(await js('document.querySelector(\'[aria-label="动画材质导入"]\').value'),'legacy');
  await select('动画 GLB 文件','incoming/character.glb');await select('动画材质导入','standard-pbr');
  await snap('01-selected-full-character');
  await click('检查动画');await wait('document.querySelector("dialog").innerText.includes("检查通过")');
  report.cases.push('ordinary-dialog-full-character-inspection');save();
  await click('预览导入变更');await wait('document.querySelector("dialog").innerText.includes("文件变更预览")');
  const records=()=>readdirSync(join(root,'.aigame/local/changes')).filter(p=>p.endsWith('.json')).map(p=>JSON.parse(readFileSync(join(root,'.aigame/local/changes',p),'utf8')));
  const pending=records().find(r=>r.status==='awaitingApproval'&&r.operations.some(o=>o.command==='animation.import.create'));
  assert(pending);assert.equal(pending.approval,null);assert.equal(pending.operations[0].input.materialMode,'standard-pbr');
  report.proposal={id:pending.id,hash:pending.proposalHash,files:pending.files.map(f=>({path:f.path,beforeHash:f.beforeHash,afterHash:f.afterHash}))};
  assert(pending.files.some(f=>f.path.endsWith('.animation.json')));await snap('02-reviewed-proposal');
  await click('确认导入动画');
  await wait('!!document.querySelector(".complete-change-review")');
  await click('确认完整提案','.complete-change-review');
  report.reviewedFiles=[];
  for (const item of pending.files) {
   assert(await js('document.querySelector(\'.complete-change-review [data-review-action="approve"]\').disabled'));
   await js(`Array.from(document.querySelectorAll('.complete-change-review nav button')).find(b=>b.title===${JSON.stringify(item.path)}).click()`);
   await wait('!!document.querySelector(".paged-change-text") || document.querySelector(\'.complete-change-review [data-review-action="confirm"]\')?.disabled===false');
   if(await js('!!document.querySelector(".paged-change-text")')){
    for (;;) {
     const next=await js('(()=>{const b=Array.from(document.querySelectorAll(".paged-change-text button")).find(b=>b.textContent==="下一页");if(!b||b.disabled)return false;b.click();return true;})()');
     if(!next)break;
     await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    }
   }
   await click('确认此文件内容','.complete-change-review');
   report.reviewedFiles.push(item.path);save();
   if(item.path.endsWith('.glb'))await snap('review-model-'+report.reviewedFiles.length);
  }
  await click('批准完整变更','.complete-change-review');
  await wait('document.querySelector("dialog").innerText.includes("已导入")');
  const applied=records().find(r=>r.id===pending.id);assert.equal(applied.status,'applied');assert.equal(applied.proposalHash,pending.proposalHash);assert(applied.approval);
  const asset=JSON.parse(readFileSync(join(root,'assets/asset-manifest.json'),'utf8')).assets.find(a=>a.kind==='mesh');
  assert.equal(asset.status,'ready');assert.equal(asset.source.schemaVersion,'1.2.0');
  const model=JSON.parse(readFileSync(join(root,asset.source.path),'utf8'));
  report.asset={id:asset.id,path:asset.path,source:asset.source,bytes:asset.bytes};
  const animationPath=pending.files.find(f=>/^animations\/[a-f0-9]+\.animation\.json$/.test(f.path)).path;
  const animation=JSON.parse(readFileSync(join(root,animationPath),'utf8'));
  assert.equal(animation.skins.length,9);assert.equal(animation.clips.length,4);
  report.animation={path:animationPath,skins:animation.skins.length,clips:animation.clips.map(c=>({id:c.id,name:c.name})),skeletons:animation.skeletons.length};
  report.cases.push('review-exact-proposal-approve-install-publish-nine-parts-four-clips');save();await snap('03-imported');
  await click('打开动画');await wait('!!document.querySelector(".animation-source-inspector")');
  await click('读取动画','.animation-source-inspector');
  await wait('document.querySelector(".animation-source-inspector").innerText.includes("已读取 4 个片段")');
  report.cases.push('open-editable-animation-read-four-clips');
  for(const zoom of [1,1.5]){
   win.webContents.setZoomFactor(zoom);await delay(150);
   assert(await js('document.documentElement.scrollWidth<=innerWidth+1'));await snap('04-animation-'+zoom);
  }
  report.status='PASS';
 }catch(error){report.status='FAIL';report.error=String(error.stack??error);await snap('failure').catch(()=>{});report.dom=await js('document.body.innerText').catch(()=> 'unavailable');}
 finally{save();win?.destroy();app.exit(report.status==='PASS'?0:1);}
}
app.on('browser-window-created',(_event,window)=>{if(win)return;win=window;win.setSize(1440,920);win.webContents.once('did-finish-load',()=>{win.showInactive();void run();});});
await import(pathToFileURL(mainEntry).href);
