import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
const {out,root,appRoot,proposal}=JSON.parse(readFileSync(process.argv[2],'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;
process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';
process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=out+'/compute';
delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
let win,started=false;
const cases=[],errors=[];
const js=code=>win.webContents.executeJavaScript(code);
async function check(id,run){try{cases.push({id,status:'PASS',details:await run()});}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});}}
async function probe(){
  if(started)return;started=true;
  try{
    const deadline=Date.now()+15000;
    while(!await js("Boolean(document.querySelector('.ide-shell-v2')&&window.aiGameStudio)")){
      assert(Date.now()<deadline,'Workbench did not mount');await new Promise(r=>setTimeout(r,30));
    }
    await check('ordinary-desktop-admits-complete-v2-aggregate',async()=>{
      const result=await js(`window.aiGameStudio.workspace.changeSets.propose({summary:'Ordinary desktop aggregate admission',operations:['desktop-a.txt','desktop-b.txt'].map(path=>({command:'project.file.create',input:{path,content:'x'.repeat(140000)}}))})`);
      writeFileSync(out+'/ordinary-propose.json',JSON.stringify(result,null,2));
      assert.equal(result.ok,true,JSON.stringify(result));
      assert.equal(result.value.reviewProtocol,'changeset-review/2');
      assert.equal(result.value.files.length,2);
      return {id:result.value.id,version:result.value.reviewProtocol};
    });
    await check('desktop-approval-requires-complete-owner-bound-review',async()=>{
      const result=await js(`window.aiGameStudio.workspace.changeSets.approve(${JSON.stringify(proposal.id)})`);
      writeFileSync(out+'/unreviewed-approve.json',JSON.stringify(result,null,2));
      assert.equal(result.ok,false,'Desktop approved a v2 proposal without reading any complete review page/file');
      assert.equal(result.error.code,'CHANGESET_REVIEW_REQUIRED');
      return {code:result.error.code};
    });
  }catch(error){errors.push(String(error.stack??error));}
  finally{
    writeFileSync(out+'/ui-result.json',JSON.stringify({cases,errors,versions:process.versions},null,2));
    win.destroy();app.exit(errors.length||cases.some(c=>c.status==='FAIL')?1:0);
  }
}
app.on('browser-window-created',(_event,window)=>{win=window;win.webContents.once('did-finish-load',()=>{win.showInactive();void probe();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
