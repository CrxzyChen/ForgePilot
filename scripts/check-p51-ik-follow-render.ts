import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
const input = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  root = input.root;
const output = mkdtempSync(resolve('artifacts/p51-ik-follow-render-'));
const snapshot = structuredClone(input.expectedSnapshot),
  owner = snapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
assert(
  snapshot.payload.drawables.some(
    (d: { worldMatrix?: unknown }) => d.worldMatrix,
  ),
  'Expected an animated bone attachment',
);
snapshot.payload.cameras = [
  {
    id: 'camera:ik-follow',
    space: '3d',
    primary: true,
    transform3d: {
      position: [
        owner.transform3d.position[0],
        owner.transform3d.position[1] + 1,
        owner.transform3d.position[2] + 4,
      ],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    },
    near: 0.01,
    far: 100,
    verticalFovRadians: Math.PI / 3,
    clearColor: [0.03, 0.05, 0.075, 1],
  },
];
const asset = JSON.parse(
  readFileSync(join(root, 'assets/asset-manifest.json'), 'utf8'),
).assets.find((a: { id: string }) => a.id === owner.asset.id);
const args = {
  projectRoot: root,
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
  requestId: 'ik_follow',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
};
const model = buildModelResourcePreview({ ...args, kind: 'resource-preview' });
const animation = buildAnimationResourcePreview({
  ...args,
  kind: 'animation-resource-preview',
  expectedSourceHash:
    owner.animation.schemaVersion === '1.4.0'
      ? owner.animation.retarget.targetHash
      : owner.constraints.sourceHash,
  binding: owner.animation,
  constraints: owner.constraints,
});
const fixture = {
  snapshot,
  asset,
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
writeFileSync(
  join(output, 'native-fixture.json'),
  JSON.stringify({ root, snapshot }),
);
const modulePath = (p: string) =>
  JSON.stringify(resolve(p).replaceAll('\\', '/'));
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
try {
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
const owner=f.snapshot.payload.drawables.find(d=>d.animation),follower=f.snapshot.payload.drawables.find(d=>d.worldMatrix);
const resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}};
const ar={...resource,binding:owner.animation,constraints:owner.constraints,data:f.animation};ar.key=animationResourceKey(ar);
function render(){drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');return {pixels,png:canvas.toDataURL()};}
const full=render();follower.visible=false;const hidden=render();follower.visible=true;disposeWebGl3D(canvas);const rebuilt=render();
const count=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0);
const visible=count(full.pixels,hidden.pixels);if(visible<=100)throw Error('Attachment missing from actual image: '+visible);if(count(full.pixels,rebuilt.pixels)!==0)throw Error('Rebuilt attachment differs');
window.result={status:'PASS',visibleChannels:visible,reconstructedExact:true,frames:[{name:'studio-follow',png:full.png},{name:'studio-owner-only',png:hidden.png}]};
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
  `const{app,BrowserWindow}=require('electron'),fs=require('fs');app.setPath('userData',${JSON.stringify(join(output, 'userdata'))});app.whenReady().then(async()=>{try{const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}});await w.loadFile(${JSON.stringify(join(output, 'index.html'))});let r;for(let i=0;i<500;i++){r=await w.webContents.executeJavaScript('window.result');if(r)break;await new Promise(x=>setTimeout(x,20));}if(!r)throw Error('timeout');for(const f of r.frames??[]){fs.writeFileSync(${JSON.stringify(output)}+'/'+f.name+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(r,null,2));console.log(JSON.stringify(r));app.exit(r.status==='PASS'?0:1)}catch(e){console.error(e);app.exit(1)}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(output, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  'PASS Studio animated mesh, visible socket attachment and exact reconstruction: ' +
    output,
);
