import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { build } from 'esbuild';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

/** Isolated real Electron viewport, real IPC image backend and real WebGL2.
 * This does not replace the user's Studio or claim model-driven authoring. */
export async function checkStudioImageWindow(output: string, projectRoot: string, snapshot: RuntimeRenderSnapshot) {
  mkdirSync(output, { recursive: true });
  const preload = join(output, 'preload.cjs');
  writeFileSync(preload, `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('aiGameStudio',{workspace:{onExternalChange:()=>()=>{},nativeImageResource:(...args)=>ipcRenderer.invoke('image',...args),assetPreview:(...args)=>ipcRenderer.invoke('asset',...args)}});`);
  writeFileSync(join(output, 'index.html'), '<style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}.engine-viewport{position:relative;width:100%;height:100%}.engine-viewport-surface{position:absolute;inset:0;width:100%;height:100%}.engine-viewport-overlay{background:transparent}</style><div id="root"></div><script type="module" src="renderer.js"></script>');
  const renderer = join(output, 'renderer.tsx');
  writeFileSync(renderer, `
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {EngineViewport} from ${JSON.stringify(resolve('studio/electron/renderer/EngineViewport.tsx').replaceAll('\\', '/'))};
import {webGlVisibilityLastFrameWork} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\', '/'))};
const root=createRoot(document.querySelector('#root')), snapshot=${JSON.stringify(snapshot)};
const work={imageUploads:0,rawTextureUploads:0,framebufferAllocations:0,auxiliaryWhiteUploads:0,draws:0,drawCalls:0,instancedDrawCalls:0,instancedSubmissions:0,deletedTextures:0};
for(const [name,field] of [['texImage2D','imageUploads'],['drawArrays','draws'],['deleteTexture','deletedTextures']]){
 const original=WebGL2RenderingContext.prototype[name];WebGL2RenderingContext.prototype[name]=function(...args){if(name==='texImage2D'){work.rawTextureUploads++;if(args.length===9&&args[8]===null)work.framebufferAllocations++;else if(args.length===9&&args[2]===this.RGBA8&&args[3]===1&&args[4]===1&&args[8] instanceof Uint8Array&&args[8].length===4&&args[8].every(v=>v===255))work.auxiliaryWhiteUploads++;else work.imageUploads++;}else work[field]++;if(name==='drawArrays')work.drawCalls++;return original.apply(this,args)};
}
const drawInstanced=WebGL2RenderingContext.prototype.drawArraysInstanced;
WebGL2RenderingContext.prototype.drawArraysInstanced=function(...args){work.instancedDrawCalls++;work.drawCalls++;work.instancedSubmissions+=args[3];work.draws+=args[3];return drawInstanced.apply(this,args)};
window.errors=[];window.addEventListener('error',e=>window.errors.push(e.message));
const render=(value=snapshot)=>flushSync(()=>root.render(<EngineViewport projectRoot={${JSON.stringify(projectRoot)}} snapshot={value} mode="game" showGrid={false}/>));
render();
const wait=async predicate=>{for(let i=0;i<1000;i++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}throw Error('Viewport ready timeout: '+document.body.innerText)};
window.ready=(async()=>{
 await wait(()=>work.draws>=1024&&!document.body.innerText.includes('loading')&&!document.querySelector('.engine-viewport-error'));
 await wait(()=>work.imageUploads>=9&&!document.querySelector('.engine-viewport-error'));
 const warm={...work};const frames=[];
 for(let i=0;i<600;i++){
  const before=work.draws, beforeCalls=work.drawCalls;const start=performance.now();render({...snapshot,sequence:i+2,payload:{...snapshot.payload}});
  const handlerMs=performance.now()-start;
  await new Promise(requestAnimationFrame);
  const visibility=webGlVisibilityLastFrameWork(document.querySelector('.engine-viewport-webgl'));
  if(visibility?.mainCandidates!==1024||visibility?.mainSubmissions!==1024)throw Error('Missing full ordinary mesh main-pass submissions: '+JSON.stringify(visibility));
  frames.push({sequence:i+2,handlerMs,draws:work.draws-before,drawCalls:work.drawCalls-beforeCalls,visibility});
  if(i%20===0)await new Promise(requestAnimationFrame);
 }
 if(work.imageUploads!==warm.imageUploads)throw Error('Warm static image uploads repeated');
 if(work.rawTextureUploads!==warm.rawTextureUploads||work.rawTextureUploads!==work.imageUploads+work.framebufferAllocations+work.auxiliaryWhiteUploads)throw Error('Repeated or unaccounted hot texture allocation');
 if(frames.some(f=>f.draws<1024))throw Error('Missing ordinary mesh draws');
 const canvas=document.querySelector('.engine-viewport-webgl')||document.querySelector('canvas');
 const gl=Array.from(document.querySelectorAll('canvas')).map(c=>c.getContext('webgl2')).find(Boolean);if(!gl)throw Error('No WebGL2 context');
 const capture=gl.canvas.toDataURL('image/png');
 const debug=gl.getExtension('WEBGL_debug_renderer_info');
 const adapter=debug?{vendor:gl.getParameter(debug.UNMASKED_VENDOR_WEBGL),renderer:gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)}:{status:'UNAVAILABLE'};
 const beforeRelease={...work};render({...snapshot,sequence:602,payload:{...snapshot.payload,drawables:[],resources:[]}});
 await new Promise(r=>setTimeout(r,30));if(work.deletedTextures-beforeRelease.deletedTextures<8)throw Error('Last references did not release material textures');
 root.unmount();
 return {status:'PASS',scope:'ACTUAL_ELECTRON_ENGINE_VIEWPORT_IPC_RUST_IMAGE_DECODER_WEBGL2',objects:1024,images:8,adapter,warm,hot:{...beforeRelease},released:{...work},frames,capture,errors:window.errors,windowPerformance:'NOT_QUALIFIED_BY_THIS_CORRECTNESS_CASE'};
})().catch(error=>({status:'FAIL',message:String(error),work,body:document.body.innerText,errors:window.errors}));
`);
  const rendererBuild = await build({ entryPoints: [renderer], outfile: join(output, 'renderer.js'), bundle: true, platform: 'browser', format: 'esm', jsx: 'automatic', metafile: true, logLevel: 'error' });
  const main = join(output, 'main.ts');
  writeFileSync(main, `
import {app,BrowserWindow,ipcMain} from 'electron';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {readNativeImageResource} from ${JSON.stringify(resolve('studio/electron/native-image-resource.ts').replaceAll('\\', '/'))};
const root=${JSON.stringify(projectRoot)},calls=[];let current=true;
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
ipcMain.handle('image',async(_event,path,hash,project)=>{try{if(project!==root)throw Error('WORKSPACE_CHANGED');calls.push({path,hash});return {ok:true,value:await readNativeImageResource(root,path,hash,()=>current,${JSON.stringify(resolve('target/release/ai-game-player.exe'))})}}catch(error){return {ok:false,error:{message:String(error)}}}});
ipcMain.handle('asset',(_event,path,project)=>{if(project!==root||!/^assets\\/mesh-\\d\\.obj$/.test(path))throw Error('Unexpected asset request');return {ok:true,value:{path,dataUrl:'data:model/obj;base64,'+readFileSync(join(root,path)).toString('base64')}}});
app.whenReady().then(async()=>{try{
 const window=new BrowserWindow({show:false,width:1280,height:720,useContentSize:true,focusable:false,skipTaskbar:true,title:'R12 Studio resource probe',webPreferences:{preload:${JSON.stringify(preload)},backgroundThrottling:false}});
 await window.loadFile(${JSON.stringify(join(output, 'index.html'))});window.showInactive();
 const result=await window.webContents.executeJavaScript('window.ready');result.imageRequests=calls;current=false;
 if(result.capture){writeFileSync(${JSON.stringify(join(output, 'studio.png'))},Buffer.from(result.capture.split(',')[1],'base64'));delete result.capture;}
 writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(result));app.exit(result.status==='PASS'?0:1);
}catch(error){console.error(error);app.exit(1)}});
`);
  const mainBuild = await build({ entryPoints: [main], outfile: join(output, 'main.cjs'), bundle: true, platform: 'node', format: 'cjs', external: ['electron'], metafile: true, logLevel: 'error' });
  const run = spawnSync(electron as unknown as string, [join(output, 'main.cjs')], { encoding: 'utf8', windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  writeFileSync(join(output, 'command.json'), JSON.stringify({ command: [electron, join(output, 'main.cjs')], exit: run.status, error: run.error?.message, stdout: run.stdout, stderr: run.stderr }, null, 2));
  assert.equal(run.status, 0, String(run.error ?? run.stdout + run.stderr));
  const result = JSON.parse(readFileSync(join(output, 'result.json'), 'utf8'));
  assert.equal(result.status, 'PASS'); assert.equal(result.imageRequests.length, 8); assert.equal(result.frames.length, 600); assert.equal(result.errors.length, 0);
  return { result, sources: [...Object.keys(rendererBuild.metafile!.inputs), ...Object.keys(mainBuild.metafile!.inputs)], artifacts: [join(output, 'result.json'), join(output, 'command.json'), join(output, 'studio.png'), preload, renderer, main, join(output, 'index.html')] };
}
