import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import electron from 'electron';
import { build } from 'esbuild';
import { readRgbaCapture } from './fixtures/read-rgba-capture.ts';
import { startModelResourcePreview } from '../studio/model/model-import-preview-executor.ts';
const source = resolve(process.argv[2]!);
const snapshot = JSON.parse(
  readFileSync(join(source, 'snapshot.json'), 'utf8'),
);
const playerCapture = readRgbaCapture(join(source, 'player.png'));
const { width, height } = playerCapture;
const base = resolve('artifacts/r10-native-render3d-webgl-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'studio/model/model-resource-preview.ts',
  'studio/electron/renderer/obj-resource-loader.ts',
  'docs/testing/R10-OBJ-RESOURCE-PREVIEW-v1.json',
  'studio/compiler/native-resource-catalog.ts',
  'docs/testing/R10-NATIVE-GLB-PREVIEW-v1.json',
  'scripts/check-r10-native-render3d-webgl.ts',
  'studio/electron/renderer/webgl3d-renderer.ts',
  'studio/presentation/affine-camera3d.ts',
  'docs/testing/R10-NATIVE-RENDER3D-WEBGL-v1.json',
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const hashes = Object.fromEntries(files.map((p) => [p, hash(p)]));
const objSources = Object.fromEntries(
  (snapshot.payload.resources ?? [])
    .filter((a: { projectPath: string }) => a.projectPath.endsWith('.obj'))
    .map((a: { projectPath: string }) => [
      a.projectPath,
      'data:model/obj;base64,' +
        readFileSync(join(source, 'project', a.projectPath)).toString('base64'),
    ]),
);
const modelResources = [];
for (const asset of snapshot.payload.resources ?? []) {
  if (!asset.projectPath.toLowerCase().endsWith('.glb')) continue;
  const expectedArtifactHash = asset.derivedHash ?? asset.sourceHash;
  const data = await startModelResourcePreview({
    kind: 'resource-preview',
    projectRoot: join(source, 'project'),
    resourceId: asset.id,
    expectedArtifactHash,
    requestId: 'native_webgl_fixture',
    inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  }).result;
  assert.equal(
    data.preview.images.length,
    0,
    'This geometry fixture uses no textures',
  );
  modelResources.push({
    resourceId: asset.id,
    expectedArtifactHash,
    key: `${asset.id}@${expectedArtifactHash}`,
    status: 'ready',
    data,
    textures: [],
  });
}
writeFileSync(
  join(output, 'index.html'),
  '<canvas></canvas><script type="module" src="renderer.js"></script>',
);
writeFileSync(
  join(output, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${JSON.stringify(resolve('studio/electron/renderer/webgl3d-renderer.ts').replaceAll('\\', '/'))};
import {ObjResourceLoader} from ${JSON.stringify(resolve('studio/electron/renderer/obj-resource-loader.ts').replaceAll('\\', '/'))};
const canvas=document.querySelector('canvas');
const snapshot=${JSON.stringify(snapshot)};
const frames=[];
window.resultPromise=(async()=>{
let loader;
try {
 const sources=${JSON.stringify(objSources)};
 const targets=snapshot.payload.resources.filter(a=>a.projectPath.endsWith('.obj')).map(a=>({path:a.projectPath,hash:a.derivedHash??a.sourceHash}));
 loader=new ObjResourceLoader(async path=>sources[path],()=>{});
 loader.setTargets(targets);
 for(let i=0;i<500&&Object.keys(loader.sources).length<targets.length&&!loader.error;i++)await new Promise(r=>setTimeout(r,10));
 if(loader.error)throw Error(loader.error);
 if(Object.keys(loader.sources).length!==targets.length)throw Error('OBJ loading timeout');
 const draw=(frame=snapshot,sources=loader.sources)=>drawWebGl3D({canvas,snapshot:frame,modelResources:${JSON.stringify(modelResources)},assetSources:sources,width:${width},height:${height},pixelRatio:1});
 const regions=draw();
 if(regions.length!==3)throw Error('Missing native hit regions');
 const gl=canvas.getContext('webgl2');
 if(gl.getError()!==gl.NO_ERROR)throw Error('GL error');
 frames.push({name:'studio',png:canvas.toDataURL()});
 let warmUploads=0,released=0;
 if(targets.length){
  const upload=gl.bufferData.bind(gl),remove=gl.deleteBuffer.bind(gl);
  gl.bufferData=(...args)=>{warmUploads++;return upload(...args)};
  for(let i=0;i<8;i++)draw();
  if(warmUploads!==0)throw Error('Warm OBJ upload repeated');
  let rejected=false;try{draw(snapshot,{})}catch{rejected=true}
  if(!rejected)throw Error('Missing OBJ fell back to primitive');
  gl.deleteBuffer=(buffer)=>{released++;remove(buffer)};
  draw({...snapshot,payload:{...snapshot.payload,drawables:[]}});
  if(released!==1)throw Error('Unused shared OBJ buffer was not released once');
  gl.bufferData=upload;gl.deleteBuffer=remove;
 }
 window.result={status:'PASS',qualification:'NOT_RUN',regions,frames,warmUploads,released};
}catch(e){window.result={status:'FAIL',error:String(e),frames};}finally{loader?.dispose();disposeWebGl3D(canvas);}
return window.result;})();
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
await w.loadFile(${JSON.stringify(join(output, 'index.html'))});const result=await w.webContents.executeJavaScript('window.resultPromise');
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
const studio = readRgbaCapture(join(output, 'studio.png'));
assert.equal(studio.width, width);
assert.equal(studio.height, height);
const foreground = (pixels: Buffer, i: number) =>
  [0, 1, 2].reduce((n, c) => n + Math.abs(pixels[i * 4 + c]! - pixels[c]!), 0) >
  24;
let intersection = 0,
  union = 0;
for (let i = 0; i < width * height; i++) {
  const a = foreground(studio.pixels, i),
    b = foreground(playerCapture.pixels, i);
  if (a && b) intersection++;
  if (a || b) union++;
}
assert(union > 400);
const iou = intersection / union;
result.geometry = { intersection, union, iou, threshold: 0.98 };
result.source = source;
if (iou < 0.98) result.status = 'FAIL';

writeFileSync(
  join(output, 'result.json'),
  JSON.stringify({ ...result, hashes, hashesVerified: true }, null, 2),
);
assert(iou >= 0.98, `Cross-backend geometry IoU ${iou}`);
console.log('PASS native 3D WebGL', output);
