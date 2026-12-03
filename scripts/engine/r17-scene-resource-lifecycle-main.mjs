import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {app,BrowserWindow,ipcMain} from 'electron';
import {IPC_CHANNELS} from '../../studio/electron/contracts.ts';
import {trustedCommandHandler} from '../../studio/electron/command-handler.ts';
const {out}=JSON.parse(readFileSync(process.argv[2],'utf8'));app.setPath('userData',out+'/user-data');
const url=pathToFileURL(out+'/index.html').href,cases=[],calls=[],pending=[];let mode='',win;
const scene=id=>({schemaVersion:'2.0.0-alpha.1',id:'scene:'+id,space:'3d',objects:[]}),hash=s=>createHash('sha256').update(s).digest('hex');
const receipt=path=>{const id=path==='scenes/main.game.json'?'main':'second',source=JSON.stringify(scene(id));return{format:'scene-resource-context/1',source:{path,sceneId:'scene:'+id,rawSha256:hash(source),jsonSha256:hash(source)},state:'BOUND',manifest:'scripts/runtime.json',version:'game-project/10',rendering:'native-scene-render/1',resources:[],dependencies:[{path,sha256:hash(source),bytes:Buffer.byteLength(source)},{path:'scripts/runtime.json',sha256:'a'.repeat(64),bytes:150}]};};
ipcMain.handle(IPC_CHANNELS.workspaceSceneResourceContext,trustedCommandHandler(url,async(path,root)=>{
 calls.push({path,root,mode});const r=receipt(path);
 if(mode==='failure')throw Error('controlled metadata read failure');
 if(mode==='wrong-path')r.source.path='scenes/wrong.game.json';if(mode==='wrong-scene')r.source.jsonSha256='0'.repeat(64);if(mode==='bad-resources')r.resources=[{id:'mesh:bad',kind:'image',projectPath:'assets/bad.glb',sourceHash:'a'.repeat(64)}];if(mode==='unbound'){r.state='UNBOUND';r.manifest=null;r.rendering=null;}
 if(mode==='hold')return new Promise(resolve=>pending.push(()=>resolve(r)));return r;
}));
const js=s=>win.webContents.executeJavaScript(s),pause=()=>new Promise(r=>setTimeout(r,20));
async function wait(s){const end=performance.now()+8000;while(!await js(s)){assert(performance.now()<end,s);await pause();}}
const state=s=>wait(`document.querySelector('output')?.dataset.status===${JSON.stringify(s)}`);
const mount=async(root='D:/controlled/a',id='main',refresh=0,drag=0)=>{await js(`window.mount(${JSON.stringify(root)},${JSON.stringify('scenes/'+id+'.game.json')},${JSON.stringify(scene(id))},${refresh},${drag})`);};
const passed=id=>cases.push({id,status:'PASS'});
void app.whenReady().then(async()=>{try{
 win=new BrowserWindow({show:false,webPreferences:{preload:out+'/preload.cjs',contextIsolation:true,nodeIntegration:false,sandbox:true}});await win.loadURL(url);
 await mount();await state('ready');assert.equal(calls.length,1);assert.equal(await js(`document.querySelector('output').dataset.scene`),'scene:main');passed('actual-preload-and-hook-bind-saved-scene');
 for(let drag=1;drag<=30;drag++){await mount('D:/controlled/a','main',0,drag);await wait(`document.querySelector('output').dataset.drag==='${drag}'`);}assert.equal(calls.length,1);passed('thirty-drag-renders-and-equal-scene-no-new-read');
 await mount('D:/controlled/a','main',1);await wait(`document.querySelector('output')?.dataset.status==='ready'`);await pause();assert.equal(calls.length,2);passed('explicit-refresh-one-new-read');
 mode='hold';await mount('D:/controlled/a','second');await state('loading');while(!pending.length)await pause();mode='';await mount('D:/controlled/b','main');await state('ready');pending.shift()();await pause();assert.equal(await js(`document.querySelector('output').dataset.scene`),'scene:main');passed('late-old-project-response-discarded');
 mode='hold';await mount('D:/controlled/b','second');await state('loading');while(!pending.length)await pause();mode='';await mount('D:/controlled/b','main',2);await state('ready');pending.shift()();await pause();assert.equal(await js(`document.querySelector('output').dataset.path`),'scenes/main.game.json');passed('late-old-scene-response-discarded');
 mode='hold';await mount('D:/controlled/b','main',3);await state('loading');while(!pending.length)await pause();mode='';await mount('D:/controlled/b','main',4);await state('ready');pending.shift()();await pause();assert.equal(await js(`document.querySelector('output').dataset.status`),'ready');passed('late-old-refresh-discarded');
 let refresh=5;for(const invalid of ['wrong-path','wrong-scene','bad-resources','failure']){mode=invalid;await mount('D:/controlled/b','main',refresh++);await state('error');assert.equal(await js(`document.querySelector('output').dataset.scene`),undefined);assert(await js(`!!document.querySelector('output').textContent`));passed(invalid+'-clears-data');}
 mode='unbound';await mount('D:/controlled/b','main',refresh++);await state('ready');assert.equal(await js(`document.querySelector('output').dataset.binding`),'UNBOUND');assert.equal(await js(`document.querySelector('output').dataset.resources`),'0');passed('unbound-explicit-empty-context');
 mode='hold';await mount('D:/controlled/b','main',refresh++);await state('loading');while(!pending.length)await pause();await js('window.mount(null)');await wait(`!document.querySelector('output')`);pending.shift()();await pause();assert(!await js(`!!document.querySelector('output')`));passed('unmount-discards-inflight-result');
 writeFileSync(out+'/observations.json',JSON.stringify({status:'PASS',cases,calls},null,2));win.destroy();app.exit(0);
}catch(error){writeFileSync(out+'/observations.json',JSON.stringify({status:'FAIL',cases,calls,error:String(error.stack??error)},null,2));win?.destroy();app.exit(1);}});
