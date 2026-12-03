import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';
import { build } from 'esbuild';
const base = resolve('artifacts/r10-affine-camera3d-webgl-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'scripts/check-r10-affine-camera3d-webgl.ts',
  'studio/electron/renderer/webgl3d-renderer.ts',
  'studio/presentation/affine-camera3d.ts',
  'docs/testing/R10-AFFINE-CAMERA3D-WEBGL-v1.json',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(files.map((p) => [p, hash(p)]));
writeFileSync(
  join(output, 'index.html'),
  '<canvas></canvas><script type="module" src="renderer.js"></script>',
);
writeFileSync(
  join(output, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\', '/'))};
const canvas=document.querySelector('canvas');
const transform={position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]};
const snapshot={payload:{cameras:[{id:'fixture:camera',space:'3d',primary:true,transform3d:transform,
verticalFovRadians:1,near:0.1,far:100}],drawables:[{id:'fixture:cube',objectId:'fixture:object',
space:'3d',primitive:'mesh3d',visible:true,layer:0,transform3d:transform,
worldMatrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,-5,1],tint:[0.8,0.6,0.3,1]}],resources:[],lights:[]}};
const frames=[],masks=[];
try {
for(const name of ['reference','affine']) {
 if(name==='affine') {
 snapshot.payload.cameras[0].worldMatrix=[-2,0,0,0,1,3,0,0,0.5,0.25,4,0,5,-2,8,1];
 snapshot.payload.drawables[0].worldMatrix=[-2,0,0,0,1,3,0,0,0.5,0.25,4,0,2.5,-3.25,-12,1];
 }
 const regions=drawWebGl3D({canvas,snapshot,width:256,height:256,pixelRatio:1});
 if(regions.length!==1)throw Error('Missing hit region');
 const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(256*256*4);
 gl.readPixels(0,0,256,256,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
 if(gl.getError()!==gl.NO_ERROR)throw Error('GL error');
 const mask=Array.from({length:256*256},(_,i)=>[0,1,2].reduce((n,c)=>n+Math.abs(pixels[i*4+c]-pixels[c]),0)>24);
 if(mask.filter(Boolean).length<400)throw Error('Missing foreground');
 frames.push({name,png:canvas.toDataURL()});masks.push(mask);
}
const union=masks[0].filter((v,i)=>v||masks[1][i]).length;
const intersection=masks[0].filter((v,i)=>v&&masks[1][i]).length;
const iou=intersection/union;
if(iou<0.995)throw Error('Mask IoU '+iou);
snapshot.payload.cameras[0].worldMatrix=Array(16).fill(0);
let rejected=false;try{drawWebGl3D({canvas,snapshot,width:256,height:256,pixelRatio:1});}catch{rejected=true;}
if(!rejected)throw Error('Singular camera accepted');
window.result={status:'PASS',qualification:'NOT_RUN',iou,union,intersection,frames};
}catch(e){window.result={status:'FAIL',error:String(e),frames};}finally{disposeWebGl3D(canvas);}
`,
);
await build({
  entryPoints: [join(output, 'renderer.ts')],
  outfile: join(output, 'renderer.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  logLevel: 'error',
});
writeFileSync(
  join(output, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron'),fs=require('node:fs');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});
app.whenReady().then(async()=>{try{const w=new BrowserWindow({show:false});
await w.loadFile(${JSON.stringify(join(output, 'index.html'))});const result=await w.webContents.executeJavaScript('window.result');
for(const f of result.frames){fs.writeFileSync(${JSON.stringify(output)}+'/'+f.name+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}
fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(result,null,2));app.exit(result.status==='PASS'?0:1);
}catch(e){console.error(e);app.exit(1);}});
`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(output, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + ' ' + output);
for (const p of files) assert.equal(hash(p), hashes[p]);
const result = JSON.parse(readFileSync(join(output, 'result.json'), 'utf8'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ ...result, hashes, hashesVerified: true }, null, 2),
);
console.log('PASS affine camera WebGL', output);
