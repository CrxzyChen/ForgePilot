import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { app } from 'electron';

const output = process.env.REGION_OUTPUT;
const mode = process.env.REGION_EDITOR_PHASE;
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function run(window) {
  window.show();
  window.focus();
  window.webContents.focus();
  const evaluate = code => window.webContents.executeJavaScript(code);
  const wait = async (code, label) => {
    const end = Date.now() + 60000;
    while (!await evaluate(code)) {
      if (Date.now() >= end) throw Error(label + ': ' + await evaluate('document.body.innerText'));
      await delay(80);
    }
  };
  const click = async selector => {
    await wait('(() => { const e=document.querySelector(' + JSON.stringify(selector) + '); return e && !e.disabled; })()', selector);
    await evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
  };
  const call = async (method,args) => {
    const response = await evaluate('window.aiGameStudio.workspace.changeSets.' + method + '(...' + JSON.stringify(args) + ')');
    assert(response.ok, JSON.stringify(response));
    return response.value;
  };
  await wait('!!document.querySelector(".main-menu")','ordinary workbench');
  const summary = await evaluate('window.aiGameStudio.projects.current()');
  assert(summary.ok);
  const root = summary.value.root;
  assert.equal(root, process.env.AIGAME_STUDIO_UI2_GATE_PROJECT);
  if (mode === 'author') {
    const {regionCompanionSources} = await import('./region-companion-source.mjs');
    const files = regionCompanionSources(root);
    const operations = Object.entries(files).map(([path,content]) => fs.existsSync(join(root,path))
      ? {command:'project.file.write',input:{path,content,baseHash:sha(join(root,path))}}
      : {command:'project.file.create',input:{path,content}});
    const proposal = await call('propose',[{summary:'Travel between west and east camps with a persistent companion',operations},'region-companion']);
    await evaluate('window.__regionApproval=null;void window.aiGameStudio.workspace.changeSets.requestApproval('+JSON.stringify(proposal.id)+').then(r=>window.__regionApproval=r)');
    const confirm = '.complete-change-review [data-review-action="confirm"]';
    await wait('document.querySelector('+JSON.stringify(confirm)+')?.disabled===false','review ready');
    await click(confirm);
    for (const file of proposal.files) {
      await evaluate('Array.from(document.querySelectorAll(".complete-change-review nav button")).find(b=>b.title==='+JSON.stringify(file.path)+').click()');
      await wait('document.querySelector('+JSON.stringify(confirm)+')?.disabled===false','review '+file.path);
      await click(confirm);
    }
    await click('.complete-change-review [data-review-action="approve"]');
    await wait('window.__regionApproval!==null','approval completed');
    assert((await evaluate('window.__regionApproval')).ok,JSON.stringify(await evaluate('window.__regionApproval')));
    const applied = await call('apply',[proposal.id,proposal.proposalHash]);
    assert.equal(applied.status,'applied');
    for (const [path,value] of Object.entries(files)) assert.equal(fs.readFileSync(join(root,path),'utf8'),value);
    fs.writeFileSync(join(output,'editor-apply.json'),JSON.stringify(applied,null,2));
  } else {
    const applied = JSON.parse(fs.readFileSync(join(output,'editor-apply.json')));
    for (const file of applied.files) assert.equal(sha(join(root,file.path)),file.afterHash);
    await click('.activity-bar button[aria-label="资源管理器"]');
    const row = path => '.tree-row[title="'+path+'"],.tree-row[title^="'+path+' · Git："]';
    if (!await evaluate('!!document.querySelector('+JSON.stringify(row('scripts/region-travel.ts'))+')')) await click(row('scripts'));
    await click(row('scripts/region-travel.ts'));
    await wait('document.querySelector(".document-tab.active .document-tab-select")?.title==="scripts/region-travel.ts"','reopened saved source');
    await wait('!!document.querySelector(".source-editor .monaco-editor")','saved source editor');
  }
  fs.writeFileSync(join(output,'editor-'+mode+'.png'),(await window.webContents.capturePage()).toPNG());
  fs.writeFileSync(join(output,'editor-'+mode+'.json'),JSON.stringify({status:'PASS',mode,root,pid:process.pid}));
}
let started = false;
app.on('browser-window-created',(_event,window) => window.webContents.once('did-finish-load',() => {
  if (started) return;
  started = true;
  run(window).then(()=>app.quit()).catch(error=>{
    fs.writeFileSync(join(output,'editor-'+mode+'-failure.txt'),error.stack);
    app.exit(1);
  });
}));
void import(pathToFileURL(resolve(process.env.REGION_MAIN || 'dist/electron/main/main.js')).href);
