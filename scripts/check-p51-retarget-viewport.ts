import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
const evidence = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const base = JSON.parse(readFileSync(evidence.base, 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-retarget-viewport-'));
const asset = JSON.parse(
  readFileSync(join(evidence.root, 'assets/asset-manifest.json'), 'utf8'),
).assets.find((a: { id: string }) => a.id === evidence.mesh);
const input = {
  projectRoot: evidence.root,
  requestId: 'retarget_viewport',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
const animation = buildAnimationResourcePreview({
  ...input,
  kind: 'animation-resource-preview',
  expectedSourceHash: evidence.binding.retarget.targetHash,
  binding: evidence.binding,
});
assert(animation.retarget);
assert(
  animation.guards.some((g) => g.path === evidence.binding.retarget.sourcePath),
);
assert(
  animation.guards.some(
    (g) => g.path === evidence.binding.retarget.profilePath,
  ),
);
const snapshot = structuredClone(base.full.renderSnapshot);
const drawable = snapshot.payload.drawables.find(
  (d: { animation?: unknown }) => d.animation,
);
snapshot.payload.drawables = [drawable];
drawable.animation = evidence.binding;
delete drawable.constraints;
delete drawable.rootMotion;
if (evidence.rootMotion) drawable.rootMotion = evidence.rootMotion;
snapshot.tick = 0;
snapshot.payload.cameras = [
  {
    id: 'camera:retarget',
    space: '3d',
    primary: true,
    transform3d: {
      position: [0, 1, 4],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
    near: 0.01,
    far: 100,
    verticalFovRadians: Math.PI / 3,
    clearColor: [0.03, 0.05, 0.075, 1],
  },
];
const fixture = {
  asset,
  binding: evidence.binding,
  snapshot,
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
const modulePath = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(output, 'native-fixture.json'),
  JSON.stringify({ root: evidence.root, snapshot }),
);
writeFileSync(
  join(output, 'index.html'),
  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; img-src 'self' data:"><canvas></canvas><script type="module" src="renderer.js"></script>`,
);
writeFileSync(
  join(output, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${modulePath('studio/electron/renderer/webgl3d-renderer.ts')};
import {animationResourceKey} from ${modulePath('studio/electron/renderer/animation-resource-loader.ts')};
const f=${JSON.stringify(fixture)},canvas=document.querySelector('canvas');
const check=(c,m)=>{if(!c)throw Error(m)};
try {
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
const resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}};
const ar={...resource,binding:f.binding,data:f.animation},drawable=f.snapshot.payload.drawables[0];
function render(){ar.binding=drawable.animation;ar.key=animationResourceKey(ar);drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'WebGL error');return {pixels,png:canvas.toDataURL()};}
const differences=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0);
const rest=render();f.snapshot.tick=15;const moved=render();check(drawable.rootMotion ? differences(rest.pixels,moved.pixels)===0 : differences(rest.pixels,moved.pixels)>100,drawable.rootMotion?'Extracted root moved mesh a second time':'Retarget motion did not change pixels');
drawable.animation.state={...drawable.animation.state,playing:false,positionTick:0,anchorTick:15};const seek=render();check(differences(rest.pixels,seek.pixels)===0,'Paused seek differs from initial frame');
disposeWebGl3D(canvas);const rebuilt=render();check(differences(seek.pixels,rebuilt.pixels)===0,'Reconstruction differs');
drawable.animation.retarget={...drawable.animation.retarget,profileHash:'0'.repeat(64)};let rejected=false;try{render()}catch{rejected=true}check(rejected,'Stale mapping accepted');
window.result={status:'PASS',frames:[{name:'rest',png:rest.png},{name:'retarget-motion',png:moved.png}],motionChannels:differences(rest.pixels,moved.pixels),sameTickSeek:true,reconstructedExact:true,staleRejected:true};
}catch(e){window.result={status:'FAIL',error:String(e),stack:e.stack}};
`,
);
await build({
  entryPoints: [join(output, 'renderer.ts')],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile: join(output, 'renderer.js'),
});
writeFileSync(
  join(output, 'main.cjs'),
  `const{app,BrowserWindow}=require('electron'),fs=require('fs');app.setPath('userData',${JSON.stringify(join(output, 'userdata'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});try{await w.loadFile(${JSON.stringify(join(output, 'index.html'))});let r;for(let i=0;i<500;i++){r=await w.webContents.executeJavaScript('window.result');if(r)break;await new Promise(x=>setTimeout(x,20));}if(!r)throw Error('timeout');for(const f of r.frames??[]){fs.writeFileSync(${JSON.stringify(output)}+'/'+f.name+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(r,null,2));console.log(JSON.stringify(r));app.exit(r.status==='PASS'?0:1)}catch(e){console.error(e);app.exit(1)}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(output, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  'PASS retarget WebGL motion, same-tick seek, reconstruction and stale binding rejection: ' +
    output,
);
