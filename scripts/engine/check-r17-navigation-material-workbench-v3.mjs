import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:net';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname,basename,relative,sep} from 'node:path';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {WORKSPACE_FINGERPRINT_EXCLUDED} from '../../studio/workspace/workspace-fingerprint.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2];assert(preparedPath);const prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const contractPath='docs/design/R17-NAVIGATION-MATERIAL-WORKBENCH-v1.json',contract=readJson('docs/design/R17-WORKBENCH-AUTHORING-JOURNEY-v1.json'),fixture=readJson(contract.fixture);
const base=resolve('artifacts/engine-functional/r17-navigation-material-workbench');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const visibilityEntry=resolve('scripts/engine/r17-player-diagnostic-workbench-main.mjs');
const inputs=new Set([process.argv[1],visibilityEntry,preparedPath,contractPath,contract.fixture,process.execPath,...Object.keys(prepared.hashes),...Object.keys(prepared.sources)]);
const source=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
const jobs=fixture.presets.map(seed=>{const root=join(out,seed.preset,'project'),reference=join(out,seed.preset,'reference');for(const dest of[root,reference]){mkdirSync(dest,{recursive:true});for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);inputs.add(from);const target=join(dest,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(from,target);}}return{id:seed.preset,root,reference,cycles:fixture.inputs.find(v=>v.preset===seed.preset).cycles};});
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const normalize=entries=>entries.map(([key,value])=>[JSON.stringify(key),value]).sort(([a],[b])=>a.localeCompare(b));
const frames=Array.from({length:24},(_,tick)=>[{action:'input:neutral',phase:'value',value:tick%5}]);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data);const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);v.error?p.reject(Error(JSON.stringify(v.error))):p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}

await runEngineGate('R17','r17-studio-ai-delivery/1','navigation-material-workbench-v3','SCOPED',jobs.map(job=>({id:job.id,async run(){
 const folder=dirname(job.root),debugPort=await port(),env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[visibilityEntry,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp;
 const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);writeFileSync(join(folder,'stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);writeFileSync(join(folder,'stderr.txt'),stderr);});
 const registry=new StudioCommandRegistry({projectRoot:job.reference,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 const row={id:job.id,root:job.root,status:'FAIL',mainPid:child.pid,steps:[]};rows.push(row);flush();
 async function evaluate(expression){const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function wait(expression,ms=60000){const until=Date.now()+ms;while(Date.now()<until){if(exited)throw Error('Electron exited early: '+stderr.slice(-4000));if(await evaluate(expression))return;await delay(50);}throw Error('UI wait failed: '+expression+'\n'+await evaluate('document.body.innerText.slice(-4000)'));}
 async function click(selector){assert(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+selector);}
 async function clickText(selector,text){assert(await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!e||e.disabled)return false;e.click();return true;})()`),'Missing or disabled '+text);}
 async function screenshot(name){const r=await cdp.call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const p=join(folder,name+'.png');writeFileSync(p,Buffer.from(r.data,'base64'));artifacts.push(p);}
 async function call(method,...args){const r=await evaluate(`window.aiGameStudio.workspace.changeSets.${method}(${args.map(JSON.stringify).join(',')})`);assert(r.ok,JSON.stringify(r));return r.value;}
 const audit=()=>existsSync(join(job.root,'.aigame/local/workspace-history.json'))?readJson(join(job.root,'.aigame/local/workspace-history.json')).entries:[];
 async function menu(name,action){await clickText('.main-menu button',name);await clickText('.main-menu-popup button',action);}
 async function runtime(){const r=await evaluate('window.aiGameStudio.workspace.snapshot()');assert(r.ok);return r.value.runtime;}
 try{
  const deadline=Date.now()+120000;let target;while(Date.now()<deadline&&!exited){try{const targets=await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=targets.find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No actual renderer target: '+stderr);cdp=await connect(target.webSocketDebuggerUrl);
  await wait(`!!document.querySelector('.main-menu')`);row.initialRuntime=await runtime();
  await click('.document-tab-select[title="scenes/main.game.json"]');await wait(`!!document.querySelector('.outline-object-select')`);
  const scene='scenes/main.game.json', scenePath=join(job.root,scene);
  const saved=()=>readJson(scenePath);
  const changeEvents=()=>audit().filter(e=>e.label==='scene.component.update');
  async function select(objectId){await clickText('.outline-object-select',objectId);await wait(`document.querySelector('.object-properties code')?.textContent===${JSON.stringify(objectId)}||[...document.querySelectorAll('.inspector-content code')].some(e=>e.textContent===${JSON.stringify(objectId)})`);}
  async function type(selector,value){await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Missing editable input');e.scrollIntoView({block:'center'});e.focus();e.select();})()`);await cdp.call('Input.insertText',{text:value});await delay(60);}
  async function enter(){await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});}
  async function escape(){await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});}
  async function operation(objectId,componentId,field,value,selector){
   await select(objectId);const before=source(job.root);assert.deepEqual(before,source(job.reference));const count=changeEvents().length;
   await type(selector,String(value));assert.deepEqual(source(job.root),before);assert.equal(changeEvents().length,count);
   await enter();const deadline=Date.now()+30000;while(hashFile(scenePath)===before[scene]&&Date.now()<deadline)await delay(50);assert.notEqual(hashFile(scenePath),before[scene]);
   const data=['position','size'].includes(field)?{[field]:{...readJson(join(job.reference,scene)).objects.find(o=>o.id===objectId).components.find(c=>c.id===componentId).data[field],x:value}}:{[field]:value};
   registry.execute('scene.component.update',{scene,objectId,componentId,data});assert.deepEqual(source(job.root),source(job.reference));
   await wait(`document.querySelector(${JSON.stringify(selector)})?.disabled===false`);await delay(100);assert.equal(changeEvents().length,count+1,'Exactly one ordinary authoring audit event');
   row.steps.push({objectId,componentId,field,value,noWritesDuringTyping:true,sourceParity:true,auditDelta:1});flush();
  }
  const paintComponent=job.id==='2d'?'fixture:shape':'fixture:material',numeric=job.id==='2d'?'size.x':'roughness',numericSelector=`.generic-component input[aria-label="${numeric}"]`,numericOriginal=job.id==='2d'?'1':'0.7';
  await select('fixture:paint');const unchanged=source(job.root),auditBefore=changeEvents().length;await type(numericSelector,job.id==='2d'?'-1':'1.5');await enter();await wait(`!!document.querySelector('.component-field-error [role=alert]')`);assert.deepEqual(source(job.root),unchanged);assert.equal(changeEvents().length,auditBefore);row.rejection=await evaluate(`document.querySelector('.component-field-error [role=alert]').textContent`);await screenshot('invalid-material-or-shape');await wait(`document.activeElement===document.querySelector(${JSON.stringify(numericSelector)})`);await escape();await wait(`document.querySelector(${JSON.stringify(numericSelector)}).value===${JSON.stringify(numericOriginal)}`);
  await operation('fixture:paint',paintComponent,'color','#336699','.generic-component input[aria-label="color"]');
  await operation('fixture:paint',paintComponent,job.id==='2d'?'size':'roughness',job.id==='2d'?10:0.4,numericSelector);
  await screenshot('saved-paint');
  async function openSource(path){
    const parts=path.split('/');for(let i=1;i<parts.length;i++){const next=parts.slice(0,i+1).join('/'),parent=parts.slice(0,i).join('/');if(!await evaluate(`!!document.querySelector(${JSON.stringify('.tree-row[title="'+next+'"]')})`))await click('.tree-row[title="'+parent+'"]');}
    await click('.tree-row[title="'+path+'"]');await wait(`document.querySelector('.source-actions span')?.textContent.trim()===${JSON.stringify(path)}&&!!document.querySelector('.monaco-editor textarea.inputarea')`);
  }
  async function editSource(content){
    await evaluate(`(()=>{const e=document.querySelector('.monaco-editor textarea.inputarea');e.focus();})()`);
    await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:2});
    await evaluate(`(()=>{const data=new DataTransfer();data.setData('text/plain',${JSON.stringify(content)});document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));})()`);await delay(100);
  }
  const sourcePath=job.id==='2d'?'scripts/runtime.json':'assets/navigation/neutral.nav.json',absolute=join(job.root,sourcePath),originalText=readFileSync(absolute,'utf8'),document=JSON.parse(originalText),sourceBefore=source(job.root),historyBefore=audit().length;
  if(job.id==='2d')document.navigation={version:'native-scene-navigation/1',source:'assets/navigation/neutral.nav.json'};else document.agents[0].speed=2;
  const edited=JSON.stringify(document);await openSource(sourcePath);await editSource(edited);assert.deepEqual(source(job.root),sourceBefore);await wait(`document.querySelector('.source-actions button')?.disabled===false`);await clickText('.source-actions button','保存');
  if(job.id==='2d'){
    await wait(`document.body.innerText.includes('NATIVE_AUTHORING_SELECTION_INVALID')`);assert.deepEqual(source(job.root),sourceBefore);assert.equal(audit().length,historyBefore);row.navigation={selectionRejected:true,sourceUnchanged:true,sourcePath};await screenshot('navigation-selection-rejected');
    await cdp.call('Emulation.setDeviceMetricsOverride',{width:960,height:640,deviceScaleFactor:1,mobile:false});await evaluate('document.documentElement.style.zoom="1.5"');
    row.errorLayout=await evaluate(`(()=>{const e=document.querySelector('.workbench-error-notice'),b=e.querySelector('button'),r=e.getBoundingClientRect(),q=b.getBoundingClientRect();return{role:e.getAttribute('role'),left:r.left,right:r.right,bottom:r.bottom,viewportWidth:innerWidth,viewportHeight:innerHeight,dismissVisible:q.left>=0&&q.right<=innerWidth&&q.bottom<=innerHeight,message:e.textContent};})()`);assert(row.errorLayout.dismissVisible);assert(row.errorLayout.left>=0&&row.errorLayout.right<=row.errorLayout.viewportWidth);await screenshot('error-960x640-150');await evaluate('document.documentElement.style.zoom=""');await cdp.call('Emulation.clearDeviceMetricsOverride');await click('[aria-label="关闭错误提示"]');assert.equal(await evaluate(`document.querySelector('.workbench-error-notice')`),null);
    await evaluate(`document.querySelector('.monaco-editor textarea.inputarea').focus()`);await cdp.call('Input.dispatchKeyEvent',{type:'keyDown',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:2});await cdp.call('Input.dispatchKeyEvent',{type:'keyUp',key:'z',code:'KeyZ',windowsVirtualKeyCode:90,modifiers:2});await wait(`document.querySelector('.source-actions button')?.disabled===true`);
  }else{
    const deadline=Date.now()+30000;while(hashFile(absolute)===sourceBefore[sourcePath]&&Date.now()<deadline)await delay(50);assert.notEqual(hashFile(absolute),sourceBefore[sourcePath]);registry.execute('project.file.write',{path:sourcePath,content:edited,baseHash:sourceBefore[sourcePath]});assert.deepEqual(source(job.root),source(job.reference));await wait(`document.querySelector('.source-actions button')?.disabled===true`);assert.equal(audit().length,historyBefore+1);row.navigation={speed:2,sourcePath,sourceParity:true,auditDelta:1};artifacts.push(absolute);await screenshot('saved-navigation');
  }
  await click('.document-tab-select[title="scenes/main.game.json"]');
  row.completedSource=source(job.root);artifacts.push(scenePath,join(job.root,'.aigame/local/workspace-history.json'));row.transactionIds=audit().map(e=>e.id);assert.equal(new Set(row.transactionIds).size,job.id==='2d'?2:3);await menu('文件','关闭项目');await wait(`!!document.querySelector('.start-shell')`);await clickText('.start-nav button','打开与最近项目');await wait(`!!document.querySelector('.recent-projects')`);
  assert(await evaluate(`(()=>{const e=[...document.querySelectorAll('.recent-projects button')].find(b=>b.querySelector('small')?.textContent===${JSON.stringify(job.root)});if(!e)return false;e.click();return true;})()`));await wait(`!!document.querySelector('.main-menu')`);await click('.document-tab-select[title="scenes/main.game.json"]');await wait(`!!document.querySelector('.outline-object-select')`);assert.deepEqual(source(job.root),row.completedSource);await select('fixture:paint');assert.equal(await evaluate(`document.querySelector('.generic-component input[aria-label="color"]').value`),'#336699');assert.equal(await evaluate(`document.querySelector(${JSON.stringify(numericSelector)}).value`),job.id==='2d'?'10':'0.4');await openSource(sourcePath);assert.deepEqual(source(job.root),row.completedSource);row.reopened=true;
  row.finalRuntime=await runtime();assert.equal(row.finalRuntime.status,'stopped');assert.equal(row.finalRuntime.tick,0);row.status='PASS';return{edits:row.steps.length,reopened:true,ordinaryInspector:true,nativeInspectorInputEvents:true,sourcePasteEvent:true,sourceParity:true,invalidMaterialOrShapeRejected:true,navigation:row.navigation,runtimeUnchanged:true,qualification:'NOT_RUN'};

 }catch(error){row.error=String(error.stack??error);flush();if(cdp)try{await screenshot('failure');row.body=await evaluate('document.body.innerText.slice(-5000)');}catch{}throw error;}
 finally{
  registry.dispose();if(cdp&&!exited){try{await evaluate('window.aiGameStudio.projects.close()');await evaluate('void window.aiGameStudio.window.close();true');}catch{}}
  const timer=setTimeout(()=>child.kill(),10000);row.applicationExit=await Promise.race([closed,delay(15000).then(()=>({code:null,signal:null,cleanupTimedOut:true}))]);clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();for(const name of['stdout.txt','stderr.txt'])if(existsSync(join(folder,name)))artifacts.push(join(folder,name));flush();
 }
}})),[...inputs],()=>artifacts);
