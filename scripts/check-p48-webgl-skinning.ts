import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
assert(process.argv[2], 'Pass generated p48 GPU packet fixture');
const packet = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const root = mkdtempSync(resolve('artifacts/p48-webgl-skinning-'));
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
const vao=gl.createVertexArray(),unpack=gl.createBuffer(),oldFeedback=gl.createTransformFeedback(),oldBuffer=gl.createBuffer(),oldTexture=gl.createTexture();
gl.bindVertexArray(vao);gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK,oldFeedback);gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,oldBuffer);
gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,oldTexture);gl.activeTexture(gl.TEXTURE3);
gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER,unpack);gl.bufferData(gl.PIXEL_UNPACK_BUFFER,16,gl.STATIC_DRAW);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
const skin=new WebGlSkinner(gl,new Uint8Array(samples[0].vertexBytes),samples[0].paletteBytes.length/64);
for(const sample of samples){skin.update(new Uint8Array(sample.paletteBytes));const actual=skin.read();sample.expected.forEach((p,i)=>p.forEach((v,j)=>close(actual[i*16+j],v)));assert(actual.every(Number.isFinite),'Nonfinite output');}
assert(gl.getParameter(gl.VERTEX_ARRAY_BINDING)===vao,'VAO leaked');assert(gl.getParameter(gl.TRANSFORM_FEEDBACK_BINDING)===oldFeedback,'Feedback leaked');assert(gl.getParameter(gl.TRANSFORM_FEEDBACK_BUFFER_BINDING)===oldBuffer,'Feedback buffer leaked');assert(gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING)===unpack,'Unpack buffer leaked');assert(gl.getParameter(gl.ACTIVE_TEXTURE)===gl.TEXTURE3,'Texture unit leaked');assert(gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL)===true,'Flip leaked');assert(gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL)===true,'Premultiply leaked');assert(!gl.isEnabled(gl.RASTERIZER_DISCARD),'Rasterizer discard leaked');
const frameVertex=new Uint8Array(128),v=new DataView(frameVertex.buffer);[1,2,3,1,0,0,1,0,1,0,0,1,0,0,1,0].forEach((x,i)=>v.setFloat32(i*4,x,true));v.setFloat32(80,1,true);
const framed=new WebGlSkinner(gl,frameVertex,1);let cases=0;
for(const [sx,sy,sz,valid,hand] of [[1,1,1,1,1],[2,3,4,1,1],[-2,3,4,1,-1],[0,0,0,0,1]]){
 const p=new Float32Array([sx,0,0,0,0,sy,0,0,0,0,sz,0,5,6,7,1]);framed.update(new Uint8Array(p.buffer));const output=framed.read();[sx+5,2*sy+6,3*sz+7].forEach((x,i)=>close(output[i],x));close(output[7],valid);close(output[11],hand);close(output[6],1);close(output[8],valid&&sx<0?-1:1);cases++;
}
const tilted=frameVertex.slice(),tiltedView=new DataView(tilted.buffer),unit=Math.SQRT1_2;
[unit,unit,0,0,unit,-unit,0,1,unit,unit,0,0].forEach((x,i)=>tiltedView.setFloat32(16+i*4,x,true));
const tiltedSkin=new WebGlSkinner(gl,tilted,1);tiltedSkin.update(new Uint8Array(new Float32Array([2,0,0,0,0,3,0,0,0,0,4,0,0,0,0,1]).buffer));
const tiltedOutput=tiltedSkin.read();close(tiltedOutput[4],3/Math.sqrt(13));close(tiltedOutput[5],2/Math.sqrt(13));close(tiltedOutput[8],2/Math.sqrt(13));close(tiltedOutput[9],-3/Math.sqrt(13));close(tiltedOutput[12],3/Math.sqrt(13));tiltedSkin.dispose();
const eight=frameVertex.slice(),eightView=new DataView(eight.buffer),palette=new Float32Array(8*16);
for(let i=0;i<8;i++){const base=i<4?64:96; eightView.setUint32(base+(i%4)*4,i,true);eightView.setFloat32(base+16+(i%4)*4,1/8,true);palette.set([1,0,0,0,0,1,0,0,0,0,1,0,i,0,0,1],i*16);}
const eightSkin=new WebGlSkinner(gl,eight,8);eightSkin.update(new Uint8Array(palette.buffer));close(eightSkin.read()[0],4.5);
let rejected=false;try{skin.update(new Uint8Array(0));}catch{rejected=true;}assert(rejected,'Invalid palette accepted');
const invalid=frameVertex.slice();new DataView(invalid.buffer).setUint32(64,99,true);rejected=false;try{new WebGlSkinner(gl,invalid,1);}catch{rejected=true;}assert(rejected,'Invalid bone accepted');
assert(gl.getError()===gl.NO_ERROR,'WebGL error');
eightSkin.dispose();framed.dispose();skin.dispose();skin.dispose();rejected=false;try{skin.read();}catch{rejected=true;}assert(rejected,'Disposed resource reused');
const ext=gl.getExtension('WEBGL_debug_renderer_info');window.result={status:'PASS',samples:samples.length,frameCases:cases,eightInfluences:true,stateRestored:true,disposed:true,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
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
