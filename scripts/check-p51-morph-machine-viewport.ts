import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, cpSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { sampleAnimationMachineMorphWeights } from '../studio/animation/animation-morph.ts';
import { sampleAnimationLayerMorphWeights } from '../studio/animation/animation-morph-layers.ts';
const f = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  camera = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const output = mkdtempSync(resolve('artifacts/p51-morph-machine-viewport-'));
const snapshot = structuredClone(
  process.argv.includes('--transition')
    ? f.transitionSnapshot
    : (f.expectedSnapshot ?? f.snapshot),
);
snapshot.payload.cameras = camera.snapshot.payload.cameras;
snapshot.payload.lights = camera.snapshot.payload.lights;
snapshot.payload.drawables = snapshot.payload.drawables.slice(0, 1);
const drawable = snapshot.payload.drawables[0],
  asset = (
    f.package?.assets ??
    JSON.parse(readFileSync(join(f.root, 'assets/asset-manifest.json'), 'utf8'))
      .assets
  ).find((a: { id: string }) => a.id === drawable.asset.id);
const nodeMotion = process.argv.includes('--node-motion');
if (nodeMotion) {
  assert(['1.6.0', '1.7.0'].includes(drawable.animation.schemaVersion));
  const root = join(output, 'project');
  cpSync(f.root, root, {
    recursive: true,
    filter: (p) =>
      !p.split(/[\\/]/).some((s) => s === '.git' || s === '.aigame'),
  });
  f.root = root;
  const path = join(root, drawable.animation.sourcePath),
    source = JSON.parse(readFileSync(path, 'utf8'));
  const node = source.nodes.find(
    (n: { id: string }) =>
      n.id ===
      source.meshes.find(
        (m: { id: string }) => m.id === drawable.animation.meshBindingId,
      ).nodeId,
  );
  source.clips[0].tracks.push({
    id: 'track:persisted-node-motion',
    target: { kind: 'node', id: node.id },
    path: 'translation',
    interpolation: 'LINEAR',
    keys: [
      { id: 'key:persisted-a', tick: 0, value: node.pose.translation },
      {
        id: 'key:persisted-b',
        tick: 60,
        value: [
          node.pose.translation[0],
          node.pose.translation[1] + 1,
          node.pose.translation[2],
        ],
      },
    ],
  });
  const bytes = JSON.stringify(source);
  writeFileSync(path, bytes);
  const hash = createHash('sha256').update(bytes).digest('hex');
  (drawable.animation.schemaVersion === '1.7.0'
    ? drawable.animation.machine
    : drawable.animation.layerStack
  ).sourceHash = hash;
  drawable.morph.sourceHash = hash;
}
const input = {
  projectRoot: f.root,
  requestId: 'morph_machine_viewport',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
const animation = buildAnimationResourcePreview({
  ...input,
  kind: 'animation-resource-preview',
  expectedSourceHash: drawable.morph.sourceHash,
  binding: drawable.animation,
  morph: drawable.morph,
});
if (['1.6.0', '1.7.0'].includes(drawable.animation.schemaVersion))
  drawable.morph.weights = {};
const expected =
  drawable.animation.schemaVersion === '1.2.0' ||
  drawable.animation.schemaVersion === '1.6.0'
    ? sampleAnimationLayerMorphWeights(
        animation.morph!.definition,
        animation.source,
        animation.layerStack!.definition,
        drawable.animation.layerStack.state,
      )
    : sampleAnimationMachineMorphWeights(
        animation.morph!.definition,
        animation.source,
        (drawable.animation.schemaVersion === '1.7.0'
          ? drawable.animation.machine
          : drawable.animation.machine.checkpoint
        ).state,
      );
const fixture = {
  nodeMotion,
  snapshot,
  asset,
  expected,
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
  JSON.stringify({ root: f.root, snapshot, expected }),
);
const mod = (p: string) => JSON.stringify(resolve(p).replaceAll('\\', '/'));
writeFileSync(
  join(output, 'index.html'),
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; img-src \'self\' data:"><canvas></canvas><script type="module" src="renderer.js"></script>',
);
writeFileSync(
  join(output, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${mod('studio/electron/renderer/webgl3d-renderer.ts')};
import {animationResourceKey} from ${mod('studio/electron/renderer/animation-resource-loader.ts')};
const f=${JSON.stringify(fixture)},canvas=document.querySelector('canvas'),check=(c,m)=>{if(!c)throw Error(m);};
try {
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
const d=f.snapshot.payload.drawables[0],resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}},ar={...resource,binding:d.animation,morph:d.morph,data:f.animation};
function render(){ar.binding=d.animation;ar.morph=d.morph;ar.key=animationResourceKey(ar);drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'GL error');return{pixels,png:canvas.toDataURL()};}
const diff=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0);
const blend=render();d.morph={...d.morph,weights:f.expected};const explicit=render();check(diff(blend.pixels,explicit.pixels)===0,'Analytic override mismatch');
const target=Object.keys(f.expected)[0];d.morph={...d.morph,weights:{[target]:0}};const zero=render();d.morph={...d.morph,weights:{[target]:1}};const one=render();
check(diff(zero.pixels,blend.pixels)>100 && diff(one.pixels,blend.pixels)>100,'Blend must lie between endpoints');
d.morph={...d.morph,weights:{}};disposeWebGl3D(canvas);check(diff(blend.pixels,render().pixels)===0,'Rebuild mismatch');
let nodePose;const nodeFrames=[];
if(d.animation.schemaVersion==='1.6.0' && !f.nodeMotion) {
  const source=f.animation.source,node=source.nodes.find(n=>n.id===source.meshes.find(m=>m.id===d.animation.meshBindingId).nodeId),clip=source.clips[0],originalTracks=structuredClone(clip.tracks),originalPose=structuredClone(node.pose);
  clip.tracks.push({id:'track:viewport-node',target:{kind:'node',id:node.id},path:'translation',interpolation:'LINEAR',keys:[{id:'key:node-a',tick:0,value:originalPose.translation},{id:'key:node-b',tick:60,value:[originalPose.translation[0],originalPose.translation[1]+1,originalPose.translation[2]]}]});
  disposeWebGl3D(canvas);const animated=render();
  const state=d.animation.layerStack.state,position=p=>Math.min(60,p.positionTick+(p.playing?(state.tick-p.anchorTick)*source.ticksPerSecond/p.simulationTicksPerSecond*p.speed.numerator/p.speed.denominator:0))/60;
  const expected=position(state.playbacks['animation-instance:rest'])*(1-state.parameters.amount)+position(state.playbacks['animation-instance:full'])*state.parameters.amount;
  clip.tracks=originalTracks;node.pose.translation[1]+=expected;disposeWebGl3D(canvas);const explicitPose=render();
  check(diff(animated.pixels,explicitPose.pixels)===0,'Layer node pose disagrees with analytic static transform');
  const changed=diff(blend.pixels,animated.pixels);check(changed>100,'Node layer pose did not affect geometry');
  nodePose={analyticFrameExact:true,changedChannels:changed};
  nodeFrames.push({name:'node-motion',png:animated.png},{name:'node-analytic',png:explicitPose.png});
  node.pose=originalPose;disposeWebGl3D(canvas);check(diff(blend.pixels,render().pixels)===0,'Node pose restore mismatch');
}
f.snapshot.tick++;let rejected=false;try{render()}catch{rejected=true;}check(rejected,'Stale checkpoint accepted');
window.result={passed:true,nodePose,analyticOverrideExact:true,rebuildExact:true,staleCheckpointRejected:true,frames:[{name:'blend',png:blend.png},{name:'zero',png:zero.png},{name:'one',png:one.png},...nodeFrames]};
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
  `const{app,BrowserWindow}=require('electron'),fs=require('fs');app.setPath('userData',${JSON.stringify(join(output, 'userdata'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false,focusable:false,webPreferences:{contextIsolation:true,sandbox:true}});try{await w.loadFile(${JSON.stringify(join(output, 'index.html'))});let r;for(let i=0;i<300;i++){r=await w.webContents.executeJavaScript('window.result');if(r)break;await new Promise(x=>setTimeout(x,30));}for(const f of r?.frames??[]){fs.writeFileSync(${JSON.stringify(output)}+'/'+f.name+'.png',Buffer.from(f.png.split(',')[1],'base64'));delete f.png;}fs.writeFileSync(${JSON.stringify(join(output, 'result.json'))},JSON.stringify(r,null,2));console.log(JSON.stringify(r));app.exit(r?.passed?0:1)}catch(e){console.error(e);app.exit(1)}});`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(output, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
writeFileSync(join(output, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr);
console.log('PASS morph machine WebGL viewport: ' + output);
