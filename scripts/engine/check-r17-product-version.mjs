import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname,relative} from 'node:path';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2];assert(preparedPath);const prepared=readJson(preparedPath);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
for(const p of['vendor/codex/package.json','node_modules/@openai/codex/package.json'])assert(!existsSync(join(prepared.applicationRoot,p)),'No AI sidecar allowed in this metadata test');
const product=readJson('package.json'),base=resolve('artifacts/engine-functional/r17-product-version');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const entry=resolve('scripts/engine/r17-product-version-main.mjs'),fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath),seed=fixture.presets[0];
const inputs=new Set([process.argv[1],entry,preparedPath,'package.json','scripts/package-studio-windows.mjs','docs/design/R17-PRODUCT-VERSION-v1.json',fixturePath,process.execPath,...Object.keys(prepared.sources),...Object.keys(prepared.hashes)]);
const jobs=['file-entry','directory-entry'].map(id=>{const folder=join(out,id),root=join(folder,'seed'),parent=join(folder,'projects');mkdirSync(parent,{recursive:true});for(const[p,h]of Object.entries(seed.sourceHashes)){const from=join(seed.root,p);assert.equal(hashFile(from),h);inputs.add(from);const dest=join(root,p);mkdirSync(dirname(dest),{recursive:true});copyFileSync(from,dest);}const launchDirectory=join(folder,'launcher');mkdirSync(launchDirectory);const manifest=join(launchDirectory,'package.json');writeFileSync(manifest,JSON.stringify({name:'ai-game-studio',version:product.version,type:'module',main:relative(launchDirectory,entry).replaceAll('\\','/')}));inputs.add(manifest);const config=join(folder,'config.json');writeFileSync(config,JSON.stringify({out,folder,parent}));inputs.add(config);return{id,folder,root,parent,config,launch:id==='file-entry'?entry:launchDirectory};});
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function connect(url){const socket=new WebSocket(url);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true});});let seq=0;const pending=new Map();socket.addEventListener('message',event=>{const v=JSON.parse(event.data);const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);v.error?p.reject(Error(JSON.stringify(v.error))):p.resolve(v.result);}});return{call:(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));}),close(){for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('CDP closed'));}pending.clear();socket.close();}};}


await runEngineGate('R17','r17-studio-ai-delivery/1','product-version','BASELINE',jobs.map(job=>({id:job.id,async run(){
 const debugPort=await port(),env={...process.env,NODE_OPTIONS:'',AIGAME_VERSION_TEST_CONFIG:job.config,AIGAME_STUDIO_ROOT:prepared.applicationRoot,AIGAME_STUDIO_USER_DATA:join(job.folder,'profile'),AIGAME_COMPUTE_SERVICE_DIRECTORY:join(job.folder,'compute'),AIGAME_STUDIO_UI2_GATE_PROJECT:job.root};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[job.launch,'--remote-debugging-port='+debugPort],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',exited=false,cdp;
 const closed=new Promise(r=>child.once('exit',(code,signal)=>{exited=true;r({code,signal});}));child.stdout.on('data',b=>{stdout=(stdout+b).slice(-524288);writeFileSync(join(job.folder,'stdout.txt'),stdout);});child.stderr.on('data',b=>{stderr=(stderr+b).slice(-524288);writeFileSync(join(job.folder,'stderr.txt'),stderr);});
 const row={id:job.id,status:'FAIL',mainPid:child.pid,projects:[],expectedVersion:product.version,mismatches:[]};rows.push(row);flush();
 async function evaluate(expression){const v=await cdp.call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(v.exceptionDetails)throw Error(JSON.stringify(v.exceptionDetails));return v.result.value;}
 async function invoke(expression){const result=await evaluate(expression);assert(result.ok,JSON.stringify(result));return result.value;}
 try{
  const deadline=Date.now()+90000;let target;while(Date.now()<deadline&&!exited){try{const ts=await(await fetch(`http://127.0.0.1:${debugPort}/json`)).json();target=ts.find(t=>t.type==='page'&&t.url.startsWith('file:'));if(target)break;}catch{}await delay(100);}assert(target,'No renderer: '+stderr);cdp=await connect(target.webSocketDebuggerUrl);
  for(let i=0;i<600;i++){if(await evaluate('!!window.aiGameStudio&&!!document.querySelector(".main-menu")'))break;await delay(50);}
  row.info=await invoke('window.aiGameStudio.app.getInfo()');assert.equal(row.info.electron,readFileSync(resolve(prepared.runtimeExecutable,'../version'),'utf8').trim());assert.notEqual(product.version,row.info.electron);
  if(row.info.version!==product.version)row.mismatches.push({field:'AppInfo.version',actual:row.info.version,expected:product.version});
  await invoke('window.aiGameStudio.projects.close()');assert.equal(await invoke('window.aiGameStudio.projects.chooseParentDirectory()'),job.parent);
  for(const preset of['empty-2d','empty-3d','empty']){
   const project=await invoke(`window.aiGameStudio.projects.create(${JSON.stringify({parentDirectory:job.parent,directoryName:preset,name:'Version '+preset,preset,initializeGit:false})})`);
   const manifestPath=join(project.root,'project.aigame.json'),manifest=readJson(manifestPath);assert.deepEqual(project.manifest,manifest);artifacts.push(manifestPath);
   const start=performance.now(),build=await invoke(`window.aiGameStudio.workspace.builds.run('development')`);const buildMs=performance.now()-start;assert(buildMs<=60000);assert.equal(build.profile,'development');
   for(const[p,h]of Object.entries(build.files)){const path=join(build.outputDirectory,p);assert.equal(hashFile(path),h);artifacts.push(path);}
   const codex=await invoke('window.aiGameStudio.codex.getState()');assert.equal(codex.threadId,null);assert.equal(codex.status,'error');assert(codex.error.includes('缺少内置 Codex'));
   row.projects.push({preset,root:project.root,manifest,build,buildMs,codex:{status:codex.status,threadId:codex.threadId,error:codex.error}});
   for(const[field,actual]of[['project.engine.version',manifest.engine.version],['build.engineVersion',build.engineVersion]])if(actual!==product.version)row.mismatches.push({preset,field,actual,expected:product.version});
   await invoke('window.aiGameStudio.projects.close()');flush();
  }
  assert.equal(row.projects.length,3);assert.deepEqual(row.mismatches,[]);row.status='PASS';return{version:product.version,actualElectron:row.info.electron,appInfo:1,projectManifests:3,buildReports:3,aiConversations:0,qualification:'NOT_RUN'};
 }catch(error){row.error=String(error.stack??error);throw error;}
 finally{
  if(cdp&&!exited){try{await evaluate('window.aiGameStudio.projects.close()');await evaluate('void window.aiGameStudio.window.close();true');}catch{}}
  const timer=setTimeout(()=>child.kill(),10000);row.applicationExit=await closed;clearTimeout(timer);cdp?.close();child.stdout.destroy();child.stderr.destroy();for(const name of['stdout.txt','stderr.txt'])if(existsSync(join(job.folder,name)))artifacts.push(join(job.folder,name));flush();
 }
}})),[...inputs],()=>artifacts);
