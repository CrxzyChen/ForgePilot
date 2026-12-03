import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
assert(process.argv[2], 'Pass generated p52 bone LOD runtime evidence');
const packet = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const root = mkdtempSync(resolve('artifacts/p52-bone-lod-webgl-'));
writeFileSync(
  join(root, 'index.html'),
  '<canvas></canvas><script type="module" src="./renderer.js"></script>',
);
writeFileSync(
  join(root, 'renderer.ts'),
  `
import {WebGlSkinner} from ${JSON.stringify(resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\', '/'))};
const gl=document.querySelector('canvas').getContext('webgl2');
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const close=(a,b)=>assert(Math.abs(a-b)<2e-5,'Mismatch '+a+' '+b);
try{
assert(gl,'WebGL2 unavailable');
const samples=${JSON.stringify(packet.samples)};
let maxError=0, count=0;
const run=(frame)=>{
 const skin=frame.skin;
 const renderer=new WebGlSkinner(gl,new Uint8Array(skin.vertexBytes),skin.paletteBytes.length/64);
 try{renderer.update(new Uint8Array(skin.paletteBytes));return Array.from(renderer.read());}finally{renderer.dispose();}
};
for(const sample of samples){
 const full=run(sample.full),reduced=run(sample.reduced),rebuilt=run(sample.reduced);
 assert(full.length===reduced.length,'Output count mismatch');
 for(let i=0;i<full.length;i++){
   maxError=Math.max(maxError,Math.abs(full[i]-reduced[i]));
   close(full[i],reduced[i]);assert(reduced[i]===rebuilt[i],'Rebuild differs');count++;
 }
 assert(sample.full.skin.paletteBytes.length===128,'Full palette');
 assert(sample.reduced.skin.paletteBytes.length===64,'Reduced palette');
}
assert(gl.getError()===gl.NO_ERROR,'WebGL error');
const ext=gl.getExtension('WEBGL_debug_renderer_info');
window.result={status:'PASS',samples:samples.length,comparedComponents:count,maxError,paletteBytes:{full:128,reduced:64},rebuildExact:true,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
}catch(e){window.result={status:'FAIL',message:String(e),stack:e.stack};}
`,
);
await build({
  entryPoints: [join(root, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(root, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(root, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron');const fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(root, 'user-data'))});app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,sandbox:true}});try{await win.loadFile(${JSON.stringify(join(root, 'index.html'))});let result;for(let i=0;i<300;i++){result=await win.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,30));}fs.writeFileSync(${JSON.stringify(join(root, 'result.json'))},JSON.stringify(result,null,2));console.log(JSON.stringify(result));win.destroy();app.exit(result?.status==='PASS'?0:1);}catch(e){console.error(e);win.destroy();app.exit(1);}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(root, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
writeFileSync(join(root, 'electron.log'), result.stdout + result.stderr);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(result.stdout, root);
