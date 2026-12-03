/** Diagnose the real ordinary shell without altering its rendering or navigation. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';

const source = resolve('scripts/engine-product/check-studio-window-clock.mjs');
const original = readFileSync(source, 'utf8');
assert(original.includes('const geometry ='), 'WINDOW_COLLECTOR_BOUNDARY');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/shell-continuity-method-'));
let prefix = original.slice(0, original.indexOf('const geometry ='));
prefix = prefix.replace("assert.equal(p.identity, 'n08-studio-window-clock-prepared/1')", "assert.equal(p.identity, 'n08-studio-engine-profile-prepared/1')");
prefix = prefix.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m, pre, _q, path) => pre + JSON.stringify(pathToFileURL(resolve(dirname(source), path)).href));
const body = `
const wrapper=join(out,'observe-main.mjs');
writeFileSync(wrapper,\`import {app} from 'electron';import {appendFileSync} from 'node:fs';
const log=(event,data={})=>appendFileSync(\${JSON.stringify(join(out,'window-events.jsonl'))},JSON.stringify({time:Date.now(),event,...data})+'\\\\n');
app.on('child-process-gone',(_e,d)=>log('child-process-gone',d));
app.on('browser-window-created',(_e,w)=>{log('window-created',{id:w.id});
 for(const event of ['show','hide','focus','blur','resize','ready-to-show','closed'])w.on(event,()=>log(event,{id:w.id}));
 for(const event of ['did-start-loading','did-stop-loading','dom-ready','did-finish-load'])w.webContents.on(event,()=>log(event,{id:w.id}));
 w.webContents.on('render-process-gone',(_e,d)=>log('render-process-gone',d));
 w.webContents.on('did-start-navigation',(_e,url,inPlace,mainFrame)=>log('navigation',{url,inPlace,mainFrame}));
});await import(\${JSON.stringify(pathToFileURL(p.entry).href)});\`);
const sha=await import('node:crypto'),png=await import('sharp');
try {
 const env={...process.env,NODE_OPTIONS:'',AIGAME_STUDIO_ROOT:p.app,AIGAME_STUDIO_USER_DATA:join(out,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:p.project,N08_WINDOW_OUTPUT:out};delete env.ELECTRON_RUN_AS_NODE;
 child=spawn(p.bootstrap,['--development',p.electron,wrapper,'--remote-debugging-address=127.0.0.1','--remote-debugging-port='+port],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});assert(child.pid);
 exitPromise=new Promise((yes,no)=>{child.once('error',no);child.once('exit',(code,signal)=>{terminal=true;yes({code,signal});});});state.pid=child.pid;
 for(const[name,stream]of [['stdout',child.stdout],['stderr',child.stderr]])stream.on('data',bytes=>appendFileSync(join(out,name+'.log'),bytes));
 let target;for(let i=0;i<300&&!terminal;i++){try{target=(await(await fetch('http://127.0.0.1:'+port+'/json')).json()).find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(200);}assert(target);cdp=await connect(target.webSocketDebuggerUrl);
 await wait('!!document.querySelector(".main-menu")',60);await delay(500);
 state.processesBefore=snapshot();
 await evaluate(\`(()=>{const selectors=['.ide-shell-v2','.workbench-titlebar','.activity-bar'];const nodes=selectors.map(s=>document.querySelector(s));if(nodes.some(n=>!n))throw Error('SHELL_MISSING');const events=[];const timeOrigin=performance.timeOrigin;const observer=new MutationObserver(rows=>{for(const r of rows)if(r.type==='childList')for(const n of r.removedNodes)if(nodes.some(root=>n===root||(n instanceof Element&&n.contains(root))))events.push({time:performance.now(),kind:'root-removed'});});observer.observe(document.body,{subtree:true,childList:true});window.__shellObserve=()=>({timeOrigin,events,runtimeStatus:window.__n08RuntimeStatus,identity:selectors.map((s,i)=>document.querySelector(s)===nodes[i]),geometry:nodes.map(n=>n.getBoundingClientRect().toJSON()),recovery:document.querySelector('.renderer-recovery-notice')?.textContent??null});const style=document.createElement('style');style.textContent='.game-runtime-editor > .engine-viewport{width:1280px;height:720px;min-width:1280px;min-height:720px;flex:none}';document.head.append(style);})()\`);
 state.initial=await evaluate('window.__shellObserve()');state.phases=[];
 async function sample(phase,count){const rows=[];for(let i=0;i<count;i++){
   const dom=await evaluate('window.__shellObserve()');assert.deepEqual(dom.identity,[true,true,true]);assert.equal(dom.timeOrigin,state.initial.timeOrigin);assert.deepEqual(dom.events,[]);assert.equal(dom.recovery,null);if(phase==='running')assert.equal(dom.runtimeStatus,'running','RUNTIME_STOPPED_DURING_SHELL_SAMPLING');
   const hashes=[],pictures=[];for(const index of [1,2]){const r=dom.geometry[index];const image=await cdp.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:{x:Math.round(r.x),y:Math.round(r.y),width:Math.floor(r.width),height:Math.floor(r.height),scale:1}});const bytes=Buffer.from(image.data,'base64');const raw=await png.default(bytes).raw().toBuffer();hashes.push(sha.createHash('sha256').update(raw).digest('hex'));pictures.push(bytes);}
   const differs=rows.length>0&&JSON.stringify(hashes)!==JSON.stringify(rows[0].hashes);if(i===0||differs||i===count-1)for(let n=0;n<pictures.length;n++){const file=join(out,phase+'-'+i+'-'+n+'.png');writeFileSync(file,pictures[n]);artifacts.push(file);}
   rows.push({time:performance.now(),hashes,differs,tick:await evaluate('window.__n08Tick??0')});await delay(100);
 }state.phases.push({phase,rows,differences:rows.filter(r=>r.differs).length});saveState();}
 await sample('idle',12);
 await click('.main-menu button','运行');await click('.main-menu-popup button','Player 诊断');
 state.started=await command('runtime.start',{ticks:1,continuous:false,seed:p.profile.seed,recordInputs:false});
 await evaluate('(()=>{const b=document.querySelector(".runtime-preview-toggle");if(b&&b.getAttribute("aria-pressed")==="false")b.click();})()');
 await wait('document.querySelector(".game-runtime-editor .engine-viewport-webgl")?.dataset.renderTick==="1"',60);
 await delay(500);await sample('paused',12);state.processesRunning=snapshot();
 state.continuousStart=Date.now();await command('runtime.resume',{continuous:true});await delay(500);await sample('running',80);state.continuousEnd=Date.now();
 state.paused=await command('runtime.pause');await delay(250);await sample('paused-after',12);
 await command('runtime.stop');await delay(250);await sample('stopped',12);state.processesAfter=snapshot();
 const events=readFileSync(join(out,'window-events.jsonl'),'utf8').trim().split('\\n').map(s=>JSON.parse(s));state.windowEvents=events;
 assert(!events.some(r=>['render-process-gone','child-process-gone'].includes(r.event)));
 assert(!events.some(r=>r.time>state.continuousStart&&r.time<state.continuousEnd&&['navigation','show','hide'].includes(r.event)));
 assert(state.phases.every(p=>p.differences===0),'STATIC_SHELL_PIXELS_CHANGED');
 state.overloads=JSON.parse(readFileSync(join(out,'schedule-timeline.json'),'utf8')).rows.filter(r=>r[1]===5).length;assert.equal(state.overloads,0,'SAMPLING_OVERLOAD');
 await click('.main-menu button','文件');await click('.main-menu-popup button','关闭项目');await wait('!!document.querySelector(".start-shell")');
 await evaluate('void window.aiGameStudio.window.close();true').catch(()=>{});state.exit=await Promise.race([exitPromise,delay(15000).then(()=>null)]);assert.deepEqual(state.exit,{code:0,signal:null});
 const ownerFile=save('owned',[...owned.values()]);state.retirement=JSON.parse(execFileSync('python',[probe,'retirement',ownerFile],{encoding:'utf8',windowsHide:true,timeout:15000}));assert.deepEqual(state.retirement.alive,[]);normal=true;state.status='PASS';
}catch(error){state.status='FAIL';state.error=String(error.stack??error);}
finally{if(!normal&&cdp&&!terminal){try{await command('runtime.stop');await command('project.close');}catch{}try{await evaluate('void window.aiGameStudio.window.close();true');}catch{}}if(child&&!terminal){state.cleanupExit=await Promise.race([exitPromise,delay(15000).then(()=>null)]);if(!terminal){state.forcedCleanup=true;execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true});await exitPromise;}}cdp?.close();saveState();}
state.scope='Sampled composed shell continuity; not physical scanout or every presented frame, and not input performance qualification';
state.hashes=Object.fromEntries([preparedPath,...Object.keys(p.sourceHashes),wrapper,process.argv[1],...artifacts].map(file=>[file,hashFile(file)]));saveState();console.log(JSON.stringify({raw:rawPath,status:state.status,error:state.error,phases:state.phases?.map(p=>({phase:p.phase,differences:p.differences,samples:p.rows.length}))}));if(state.status!=='PASS')process.exitCode=1;
`;
const generated = join(out, 'capture.mjs');
writeFileSync(generated, "import {pathToFileURL} from 'node:url';\n" + prefix + body);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({ source, sourceSha256: hashFile(source), generated, generatedSha256: hashFile(generated), observer: import.meta.filename, observerSha256: hashFile(import.meta.filename), contract: 'docs/development/contracts/N08-STUDIO-SHELL-CONTINUITY.json', qualification: 'NOT_RUN' }, null, 2));
await import(pathToFileURL(generated).href);
