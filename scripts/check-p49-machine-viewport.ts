import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import electron from 'electron';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const evidence = mkdtempSync(resolve('artifacts/p49-machine-viewport-'));
const descriptorPath =
  'models/imports/' +
  String(
    readdirSync(join(data.root, 'models/imports'), { recursive: true }).find(
      (p) => String(p).endsWith('animation.import.json'),
    ),
  ).replaceAll('\\', '/');
const manifest = JSON.parse(
    readFileSync(join(data.root, 'assets/asset-manifest.json'), 'utf8'),
  ),
  asset = manifest.assets.find((a: { id: string }) => a.id === data.meshId);
const bindings = data.cases.map(
  (c: { checkpoint: { state: { playback: unknown } } }) => ({
    schemaVersion: '1.1.0',
    descriptorPath,
    sourcePath: data.sourcePath,
    skinId: data.skinId,
    state: c.checkpoint.state.playback,
    machine: { path: data.machinePath, checkpoint: c.checkpoint },
  }),
);
const input = {
  projectRoot: data.root,
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
  requestId: 'machine_viewport',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
assert.equal(
  model.preview.images.length,
  0,
  'This analytic fixture has no textures',
);
const animation = buildAnimationResourcePreview({
  ...input,
  kind: 'animation-resource-preview',
  expectedSourceHash: data.sourceHash,
  binding: bindings[0],
});
const fixture = {
  asset,
  model,
  animation: {
    ...animation,
    parts: animation.parts.map((p) => ({
      ...p,
      vertexBytes: [...p.vertexBytes],
    })),
  },
  bindings,
  snapshots: data.cases[0]?.snapshot
    ? data.cases.map((c: { snapshot: unknown }) => c.snapshot)
    : null,
  objectId: data.objectId,
};
const modulePath = (path: string) =>
  JSON.stringify(resolve(path).replaceAll('\\', '/'));
writeFileSync(
  join(evidence, 'index.html'),
  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; img-src 'self' data:"><canvas></canvas><script type="module" src="renderer.js"></script>`,
);
writeFileSync(
  join(evidence, 'renderer.ts'),
  `
import {drawWebGl3D,disposeWebGl3D} from ${modulePath('studio/electron/renderer/webgl3d-renderer.ts')};
import {animationResourceKey} from ${modulePath('studio/electron/renderer/animation-resource-loader.ts')};
const f=${JSON.stringify(fixture)},canvas=document.querySelector('canvas'),frames=[];
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
const resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures:{bindings:new Map(),close(){}}};
const ar={...resource,binding:f.bindings[0],data:f.animation};
let d={id:'component:machine',objectId:'object:machine',space:'3d',primitive:'mesh3d',visible:true,layer:0,transform3d:{position:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]},tint:[1,1,1,1],asset:{id:f.asset.id,kind:'mesh',sourceHash:f.asset.sha256,derivedHash:f.asset.sha256,projectPath:f.asset.path},animation:f.bindings[0]};
let snapshot={protocolVersion:'3.0.0-preview.1',kind:'render.snapshot',sessionId:'session:machine',generation:1,sequence:0,tick:0,payload:{activeSceneId:'scene:machine',resources:[],lights:[],cameras:[{id:'camera:test',space:'3d',primary:true,transform3d:{position:[1,1,5],rotation:[0,0,0,1],scale:[1,1,1]},verticalFovRadians:Math.PI/3,near:.1,far:100,clearColor:[.03,.05,.075,1]}],drawables:[d]}};
function render(binding,tick){if(f.snapshots){snapshot=structuredClone(f.snapshots.find(s=>s.tick===tick)||f.snapshots[0]);d=snapshot.payload.drawables.find(d=>d.objectId===f.objectId);}d.animation=binding;snapshot.tick=tick;ar.binding=binding;ar.key=animationResourceKey(ar);const regions=drawWebGl3D({canvas,snapshot,width:320,height:240,pixelRatio:1,modelResources:[resource],animationResources:snapshot.payload.drawables.filter(item=>item.animation).map(item=>({...ar,binding:item.animation,key:animationResourceKey({...ar,binding:item.animation})}))});if(regions.length!==(f.snapshots?2:1))throw Error('Missing machine bounds');return canvas.toDataURL();}
try {
 for(const binding of f.bindings){const tick=binding.machine.checkpoint.state.tick,png=render(binding,tick);disposeWebGl3D(canvas);if(render(JSON.parse(JSON.stringify(binding)),tick)!==png)throw Error('Recreated machine pixels changed');const plain={...binding,schemaVersion:'1.0.0'};delete plain.machine;const target=render(plain,tick);const active=binding.machine.checkpoint.state.transition;if(active&&png===target)throw Error('Machine silently rendered target clip');if(!active&&png!==target)throw Error('Completed machine differs from target');frames.push({tick,png,target,blending:!!active,snapshot:{...structuredClone(snapshot),payload:{...structuredClone(snapshot.payload),drawables:snapshot.payload.drawables.map(item=>item.id===d.id?{...structuredClone(item),animation:binding}:structuredClone(item))}}});}
 const binding=f.bindings[0];let rejected=false;try{render(binding,binding.machine.checkpoint.state.tick+1);}catch{rejected=true;}if(!rejected)throw Error('Mismatched tick accepted');
 window.result={status:'PASS',frames};
}catch(e){window.result={status:'FAIL',message:String(e),stack:e.stack,frames};}
`,
);
await build({
  entryPoints: [join(evidence, 'renderer.ts')],
  outfile: join(evidence, 'renderer.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  logLevel: 'error',
});
writeFileSync(
  join(evidence, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(evidence, 'user-data'))});app.whenReady().then(async()=>{const w=new BrowserWindow({show:false});try{await w.loadFile(${JSON.stringify(join(evidence, 'index.html'))});const r=await w.webContents.executeJavaScript('window.result');for(const f of r.frames){fs.writeFileSync(${JSON.stringify(evidence)}+'/machine-'+f.tick+'.png',Buffer.from(f.png.split(',')[1],'base64'));fs.writeFileSync(${JSON.stringify(evidence)}+'/target-'+f.tick+'.png',Buffer.from(f.target.split(',')[1],'base64'));delete f.png;delete f.target;}fs.writeFileSync(${JSON.stringify(join(evidence, 'result.json'))},JSON.stringify(r,null,2));console.log(JSON.stringify(r.status));app.exit(r.status==='PASS'?0:1);}catch(e){console.error(e);app.exit(1);}});
`,
);
const run = spawnSync(
  electron as unknown as string,
  [join(evidence, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
writeFileSync(join(evidence, 'electron.log'), run.stdout + run.stderr);
assert.equal(run.status, 0, run.stdout + run.stderr + ' ' + evidence);
console.log(
  'PASS actual Studio machine viewport, target comparison, dispose/recreate and tick rejection: ' +
    evidence,
);
