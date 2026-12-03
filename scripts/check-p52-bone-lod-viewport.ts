import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { previewAnimationBoneLod } from '../studio/animation/animation-bone-lod-authoring.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { ModelImportPreviewRequests } from '../studio/electron/model-import-preview-requests.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p52-bone-lod-viewport-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8'),
  hash = (s: string) => createHash('sha256').update(s).digest('hex');
const sourcePath = 'animations/strip.animation.json',
  sourceText = read(sourcePath),
  source = JSON.parse(sourceText);
const modelText = read('models/strip.model.json');
const glb = exportModelGlb(modelText, undefined, undefined, {
  includeSourceVertexIds: true,
});
mkdirSync(join(root, 'assets/models'), { recursive: true });
const manifest = JSON.parse(read('assets/asset-manifest.json'));
const asset = manifest.assets.find(
  (a: { id: string }) => a.id === 'model:analytic-strip',
);
asset.path = 'assets/models/strip.glb';
asset.sha256 = glb.sha256;
writeFileSync(join(root, asset.path), glb.bytes);
writeFileSync(
  join(root, 'assets/asset-manifest.json'),
  JSON.stringify(manifest),
);
const resourcePath = 'animations/lod/strip.bone-lod.json';
const plan = previewAnimationBoneLod(
  {
    resourcePath,
    expectedResourceHash: null,
    id: 'bone-lod:strip',
    inspection: {
      path: sourcePath,
      expectedSourceHash: hash(sourceText),
      skeletonId: 'skeleton:chain',
      keepBoneIds: [],
      maxPositionError: 1e-10,
      sampleStepTicks: 0.25,
    },
  },
  (p) => {
    try {
      const source = read(p);
      return { path: p, source, hash: hash(source) };
    } catch {
      return null;
    }
  },
);
mkdirSync(join(root, 'animations/lod'), { recursive: true });
writeFileSync(join(root, resourcePath), plan.content);
const boneLod = {
  schemaVersion: '1.0.0' as const,
  resourcePath,
  resourceHash: hash(plan.content),
  minimumDistance: 1,
};
const binding = {
  schemaVersion: '1.3.0' as const,
  descriptorPath: null,
  sourcePath,
  skinId: source.skins[0].id,
  state: {
    schemaVersion: '1.0.0' as const,
    instanceId: 'animation-instance:strip',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: true,
    loop: false,
  },
};
const input = {
  kind: 'animation-resource-preview' as const,
  requestId: 'bone-lod',
  projectRoot: root,
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
  expectedSourceHash: hash(sourceText),
  binding,
  boneLod,
};
const animation = buildAnimationResourcePreview(input),
  model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
assert(animation.boneLod);
assert.equal(animation.parts[0].boneIds.length, 2);
assert.equal(animation.boneLod.parts[0].boneIds.length, 1);
const {
  kind: _kind,
  projectRoot: _root,
  inspectorExecutable: _inspector,
  ...request
} = input;
const requests = new ModelImportPreviewRequests();
const viaRequest = await requests.animationResource(
  {
    readAnimationResourcePreview: async (value: typeof request) =>
      buildAnimationResourcePreview({ ...input, ...value }),
  },
  request,
  () => true,
);
assert.equal(viaRequest.revision, animation.revision);
assert.throws(
  () =>
    buildAnimationResourcePreview({
      ...input,
      boneLod: { ...boneLod, resourceHash: '0'.repeat(64) },
    }),
  /STALE/,
);
const snapshot = JSON.parse(
  readFileSync(
    'artifacts/p51-morph-viewport-5ZXOmY/native-fixture.json',
    'utf8',
  ),
).snapshot;
const drawable = snapshot.payload.drawables[0];
delete drawable.morph;
drawable.animation = binding;
drawable.boneLod = boneLod;
drawable.asset = {
  ...drawable.asset,
  id: asset.id,
  sourceHash: asset.sha256,
  derivedHash: asset.sha256,
  projectPath: asset.path,
};
snapshot.payload.resources = [drawable.asset];
snapshot.payload.cameras[0].transform3d.position = [0.5, 1, 4];
const fixture = JSON.parse(
  JSON.stringify({ asset, binding, snapshot, animation, model }, (_, v) =>
    v instanceof Uint8Array ? [...v] : v,
  ),
);
writeFileSync(
  join(output, 'fixture.json'),
  JSON.stringify({ root, ...fixture }),
);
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
import {loadImportedModelTextures} from ${mod('studio/electron/renderer/model-import-texture-loader.ts')};
const f=${JSON.stringify(fixture)},canvas=document.querySelector('canvas'),check=(c,m)=>{if(!c)throw Error(m);};
try {
for(const p of [...f.animation.parts,...f.animation.boneLod.parts])p.vertexBytes=new Uint8Array(p.vertexBytes);
f.model.preview.images.forEach(i=>i.bytes=new Uint8Array(i.bytes));const textures=await loadImportedModelTextures({images:f.model.preview.images,textures:f.model.preview.draw.textures},new AbortController().signal);
const resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures},ar={...resource,binding:f.binding,data:f.animation},drawable=f.snapshot.payload.drawables[0];
function render(){ar.boneLod=drawable.boneLod;ar.key=animationResourceKey(ar);drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'WebGL error');return {pixels,png:canvas.toDataURL()};}
const diff=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0),state=JSON.stringify(drawable.animation.state);
const rest=render();f.snapshot.tick=30;const reduced=render();check(diff(rest.pixels,reduced.pixels)>100,'No visible animation');
f.animation.boneLod.binding.minimumDistance=100;drawable.boneLod.minimumDistance=100;const full=render();check(diff(full.pixels,reduced.pixels)===0,'Reduction changed pixels');
f.animation.boneLod.binding.minimumDistance=1;drawable.boneLod.minimumDistance=1;const switched=render();check(diff(switched.pixels,reduced.pixels)===0,'Switch mismatch');
disposeWebGl3D(canvas);const rebuilt=render();check(diff(rebuilt.pixels,reduced.pixels)===0,'Rebuild mismatch');check(JSON.stringify(drawable.animation.state)===state,'Playback mutated');
window.result={passed:true,motionChannels:diff(rest.pixels,reduced.pixels),fullReducedPixelExact:true,switchExact:true,rebuildExact:true,playbackUnchanged:true,paletteBones:{full:2,reduced:1},frames:[{name:'rest',png:rest.png},{name:'reduced',png:reduced.png},{name:'full',png:full.png}]};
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
  `const{app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(output, 'userdata'))});app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,focusable:false,webPreferences:{contextIsolation:true,sandbox:true}});try{await win.loadFile(${JSON.stringify(join(output, 'index.html'))});let r;for(let i=0;i<300;i++){r=await win.webContents.executeJavaScript('window.result');if(r)break;await new Promise(x=>setTimeout(x,30));}for(const f of r?.frames??[]){fs.writeFileSync(${JSON.stringify(output)}+'/'+f.name+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(r,null,2));console.log(JSON.stringify(r));app.exit(r?.passed?0:1);}catch(e){console.error(e);app.exit(1);}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(output, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log(
  `PASS bone LOD production preview and actual WebGL viewport: ${output}`,
);
