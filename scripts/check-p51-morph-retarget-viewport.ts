import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const camera = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-retarget-viewport-'));
const snapshot = structuredClone(camera.snapshot);
const d = snapshot.payload.drawables[0];
d.animation = f.animation;
d.morph = f.binding;
const asset = JSON.parse(
  readFileSync(join(f.root, 'assets/asset-manifest.json'), 'utf8'),
).assets.find((a: { id: string }) => a.id === d.asset.id);
const input = {
  projectRoot: f.root,
  requestId: 'expression_retarget',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
const animation = buildAnimationResourcePreview({
  ...input,
  kind: 'animation-resource-preview',
  expectedSourceHash: f.binding.sourceHash,
  binding: f.animation,
  morph: f.binding,
});
assert(animation.morph?.retarget);
assert(
  animation.guards.some(
    (g) =>
      g.path === f.binding.retarget.profilePath &&
      g.sha256 === f.binding.retarget.profileHash,
  ),
);
const fixture = {
  snapshot,
  asset,
  expected: f.samples[3].weights,
  model: {
    ...model,
    preview: {
      ...model.preview,
      images: model.preview.images.map((i) => ({ ...i, bytes: [...i.bytes] })),
    },
  },
  animation: {
    ...animation,
    parts: animation.parts.map((p) => ({
      ...p,
      vertexBytes: [...p.vertexBytes],
    })),
  },
};
const mod = (p: string) => JSON.stringify(resolve(p).replaceAll('\\', '/'));
writeFileSync(
  join(output, 'index.html'),
  '<canvas></canvas><script type="module" src="renderer.js"></script>',
);
writeFileSync(
  join(output, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${mod('studio/electron/renderer/webgl3d-renderer.ts')};
import {animationResourceKey} from ${mod('studio/electron/renderer/animation-resource-loader.ts')};
const f=${JSON.stringify(fixture)},canvas=document.querySelector('canvas'),check=(c,m)=>{if(!c)throw Error(m);};
try{
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
const d=f.snapshot.payload.drawables[0],resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}},ar={...resource,binding:d.animation,morph:d.morph,data:f.animation};
function render(tick){f.snapshot.tick=tick;ar.binding=d.animation;ar.morph=d.morph;ar.key=animationResourceKey(ar);drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'GL error');return{pixels,png:canvas.toDataURL()};}
const diff=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0);
const rest=render(0),motion=render(60);check(diff(rest.pixels,motion.pixels)>100,'Expression must change geometry');
d.morph={...d.morph,weights:f.expected};check(diff(motion.pixels,render(60).pixels)===0,'Mapped/explicit mismatch');
d.morph={...d.morph,weights:{}};check(diff(rest.pixels,render(0).pixels)===0,'Seek mismatch');
disposeWebGl3D(canvas);check(diff(motion.pixels,render(60).pixels)===0,'Rebuild mismatch');
d.morph={...d.morph,retarget:{...d.morph.retarget,profileHash:'0'.repeat(64)}};
let rejected=false;try{render(60)}catch{rejected=true;}check(rejected,'Stale driver accepted');
window.result={passed:true,changedChannels:diff(rest.pixels,motion.pixels),mappedExplicitExact:true,seekAndRebuildExact:true,staleDriverRejected:true,frames:[{name:'0',png:rest.png},{name:'60',png:motion.png}]};
}catch(e){window.result={passed:false,error:String(e),stack:e.stack};}
`,
);
await build({
  entryPoints: [join(output, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(output, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(output, 'main.cjs'),
  `
const{app,BrowserWindow,nativeImage}=require('electron'),fs=require('fs');
app.setPath('userData',${JSON.stringify(join(output, 'profile'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,focusable:false,webPreferences:{contextIsolation:true,sandbox:true}});
try{await w.loadFile(${JSON.stringify(join(output, 'index.html'))});let r;for(let i=0;i<300;i++){r=await w.webContents.executeJavaScript('window.result');if(r)break;await new Promise(x=>setTimeout(x,30));}
for(const frame of r?.frames??[]){const path=${JSON.stringify(output)}+'/webgl-'+frame.name+'.png';fs.writeFileSync(path,Buffer.from(frame.png.split(',')[1],'base64'));delete frame.png;
const a=nativeImage.createFromPath(path).toBitmap(),b=nativeImage.createFromPath(${JSON.stringify(dirname(resolve(process.argv[2])))}+'/native-retarget-'+frame.name+'.png').toBitmap();
if(!a.length||a.length!==b.length)throw Error('Missing native comparison');let total=0,outliers=0;for(let i=0;i<a.length;i++){const e=Math.abs(a[i]-b[i]);total+=e;if(e>2)outliers++;}frame.meanError=total/a.length;frame.outlierFraction=outliers/a.length;
if(frame.meanError>1||frame.outlierFraction>0.005)throw Error('Cross-renderer mismatch '+JSON.stringify(frame));}
fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(r,null,2));console.log(JSON.stringify(r));app.exit(r?.passed?0:1);
}catch(e){console.error(e);app.exit(1)}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(output, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(`PASS expression retarget WebGL/native comparison: ${output}`);
