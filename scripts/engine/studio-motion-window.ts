import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import electron from 'electron';
import { build } from 'esbuild';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';

/** Current EngineViewport in an isolated actual Electron window. Snapshots are
 * emitted by the real native host, never synthetic success/presentation DTOs. */
export async function checkStudioMotionWindow(
  output: string,
  projectRoot: string,
  snapshots: RuntimeRenderSnapshot[],
  dimension: '2d' | '3d',
) {
  assert.equal(snapshots.length, 2);
  mkdirSync(output, { recursive: true });
  const preload = join(output, 'preload.cjs');
  writeFileSync(
    preload,
    "const {contextBridge}=require('electron');contextBridge.exposeInMainWorld('aiGameStudio',{workspace:{onExternalChange:()=>()=>{}}});",
  );
  writeFileSync(
    join(output, 'index.html'),
    '<style>html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}.engine-viewport{position:relative;width:100%;height:100%}.engine-viewport-surface{position:absolute;inset:0;width:100%;height:100%}.engine-viewport-overlay{background:transparent}</style><div id="root"></div><script type="module" src="renderer.js"></script>',
  );
  const renderer = join(output, 'renderer.tsx');
  writeFileSync(
    renderer,
    `
import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {EngineViewport} from ${JSON.stringify(resolve('studio/electron/renderer/EngineViewport.tsx').replaceAll('\\', '/'))};
const root=createRoot(document.querySelector('#root')),snapshots=${JSON.stringify(snapshots)};
window.errors=[];window.addEventListener('error',e=>window.errors.push(e.message));
window.present=async index=>{
 flushSync(()=>root.render(<EngineViewport projectRoot={${JSON.stringify(projectRoot)}} snapshot={snapshots[index]} mode="game" showGrid={false}/>));
 for(let i=0;i<120;i++){
  await new Promise(requestAnimationFrame);
  if(i>=4&&document.querySelector('canvas')&&!document.querySelector('.engine-viewport-error'))return {index,tick:snapshots[index].tick,errors:window.errors};
 }
 throw Error('Viewport not ready '+document.body.innerText);
};
window.release=()=>{root.unmount();return {canvases:document.querySelectorAll('canvas').length,errors:window.errors};};
`,
  );
  const rendererBuild = await build({
    entryPoints: [renderer],
    outfile: join(output, 'renderer.js'),
    bundle: true,
    platform: 'browser',
    format: 'esm',
    jsx: 'automatic',
    metafile: true,
    logLevel: 'error',
  });
  const main = join(output, 'main.cjs');
  writeFileSync(
    main,
    `
const {app,BrowserWindow}=require('electron');const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});app.commandLine.appendSwitch('force-device-scale-factor','1');
app.whenReady().then(async()=>{let window;try{
 window=new BrowserWindow({show:false,width:960,height:600,useContentSize:true,focusable:false,skipTaskbar:true,title:'R14 Studio motion probe',webPreferences:{preload:${JSON.stringify(preload)},backgroundThrottling:false}});
 await window.loadFile(${JSON.stringify(join(output, 'index.html'))});window.showInactive();const samples=[];
 for(let index=0;index<2;index++){
  const presented=await window.webContents.executeJavaScript('window.present('+index+')');
  const capture=await window.webContents.capturePage(),size=capture.getSize(),bitmap=capture.toBitmap();
  fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+index+'.png',capture.toPNG());
  let gold=0,blue=0;for(let y=Math.floor(size.height*.2);y<size.height*.8;y++)for(let x=Math.floor(size.width*.2);x<size.width*.8;x++){
   const offset=(y*size.width+x)*4,b=bitmap[offset],g=bitmap[offset+1],r=bitmap[offset+2];
   const maximum=Math.max(r,g,b),minimum=Math.min(r,g,b),chroma=maximum-minimum;
   let hue=0;if(chroma>0){if(maximum===r)hue=60*((g-b)/chroma);else if(maximum===g)hue=60*(2+(b-r)/chroma);else hue=60*(4+(r-g)/chroma);if(hue<0)hue+=360;}
   // Classify chromatic hue rather than brightness ratios: real 3D lighting
   // changes brightness and shifts the gold fixture's RGB ratios.
   if(maximum>40&&chroma/maximum>.2&&hue>=30&&hue<=60)gold++;
   if(maximum>40&&chroma/maximum>.2&&hue>=180&&hue<=240)blue++;
  }
  if((index===0?gold:blue)<100)throw Error('Actual motion marker absent '+JSON.stringify({index,gold,blue,size}));
  if(presented.errors.length)throw Error('Renderer errors '+JSON.stringify(presented.errors));
  samples.push({index,gold,blue,size,presented});
 }
 const released=await window.webContents.executeJavaScript('window.release()');if(released.canvases!==0||released.errors.length)throw Error('Release failed');
 fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify({status:'PASS',dimension:${JSON.stringify(dimension)},samples,released,scope:'ACTUAL_ELECTRON_ENGINE_VIEWPORT_NATIVE_HOST_INPUT_SNAPSHOTS',performanceQualification:'NOT_RUN',physicalInput:'NOT_RUN'}));window.close();app.exit(0);
}catch(error){fs.writeFileSync(${JSON.stringify(join(output, 'failure.json'))},JSON.stringify({status:'FAIL',error:String(error)}));if(window)window.close();app.exit(1);}});
`,
  );
  const run = spawnSync(electron as unknown as string, [main], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 4 * 1024 ** 2,
  });
  const command = join(output, 'command.json');
  writeFileSync(
    command,
    JSON.stringify(
      {
        exit: run.status,
        error: run.error?.message,
        stdout: run.stdout,
        stderr: run.stderr,
      },
      null,
      2,
    ),
  );
  assert.equal(run.error, undefined);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const result = JSON.parse(readFileSync(join(output, 'result.json'), 'utf8'));
  assert.equal(result.status, 'PASS');
  assert.equal(result.samples.length, 2);
  return {
    result,
    sources: Object.keys(rendererBuild.metafile!.inputs),
    artifacts: [
      preload,
      renderer,
      main,
      join(output, 'index.html'),
      command,
      join(output, 'result.json'),
      join(output, 'studio-0.png'),
      join(output, 'studio-1.png'),
    ],
  };
}
