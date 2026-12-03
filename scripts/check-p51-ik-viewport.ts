import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  evidence = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.equal(evidence.status, 'PASS');
const output = mkdtempSync(resolve('artifacts/p51-ik-viewport-')),
  project = join(output, 'project');
cpSync(base.root, project, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.aigame' || s === '.git'),
});
const resourceFile = evidence.proposal.files.find((f: { path: string }) =>
  f.path.endsWith('.constraints.json'),
);
assert(resourceFile?.path);
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const sourceText = readFileSync(join(project, base.sourcePath), 'utf8'),
  source = JSON.parse(sourceText);
const skeleton = source.skeletons[0];
const tip = skeleton.bones.find((t: { parentId: string }) => {
  const mid = skeleton.bones.find((b: { id: string }) => b.id === t.parentId);
  return mid?.parentId !== null && mid?.parentId !== undefined;
});
const joint = skeleton.bones.find((b: { id: string }) => b.id === tip.parentId);
const definition = {
  schemaVersion: '1.0.0',
  id: 'constraint-set:viewport',
  animationId: source.animationId,
  constraints: [
    {
      id: 'constraint:reach',
      kind: 'two-bone-ik',
      skeletonId: skeleton.id,
      enabled: true,
      rootBoneId: joint.parentId,
      jointBoneId: joint.id,
      tipBoneId: tip.id,
      target: [0.2, 1.5, 0],
      pole: [0, 1, 1],
      minBend: 0,
      maxBend: Math.PI,
      weight: 1,
      ...base.constraint,
    },
  ],
};
const preview = callImportMcp<{ operations: unknown[] }>(
  project,
  'animation.constraints.preview',
  {
    path: base.sourcePath,
    expectedSourceHash: hash(sourceText),
    constraintPath: resourceFile.path,
    expectedConstraintHash: null,
    constraints: definition,
  },
);
const proposal = callImportMcp<{ id: string; proposalHash: string }>(
  project,
  'change.propose',
  { summary: 'IK viewport fixture', operations: preview.operations },
);
callImportMcp(project, 'change.apply', proposal);
const constraintText = readFileSync(join(project, resourceFile.path), 'utf8');
const skin = source.skins[0],
  asset = JSON.parse(
    readFileSync(join(project, 'assets/asset-manifest.json'), 'utf8'),
  ).assets.find((a: { id: string }) => a.id === skin.meshResourceId);
const constraints = {
  schemaVersion: '1.0.0',
  sourceHash: hash(sourceText),
  constraintPath: resourceFile.path,
  constraintHash: hash(constraintText),
  overrides: [],
};
const binding = {
  schemaVersion: '1.3.0',
  descriptorPath: null,
  sourcePath: base.sourcePath,
  skinId: skin.id,
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:ik-viewport',
    animationId: source.animationId,
    clipId: source.clips[0].id,
    simulationTicksPerSecond: 60,
    anchorTick: 0,
    positionTick: 0,
    speed: { numerator: 1, denominator: 1 },
    playing: false,
    loop: false,
  },
};
const input = {
  projectRoot: project,
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
  requestId: 'ik_viewport',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' });
const animation = buildAnimationResourcePreview({
  ...input,
  kind: 'animation-resource-preview',
  expectedSourceHash: hash(sourceText),
  binding,
  constraints,
});
assert(
  animation.guards.some(
    (g) =>
      g.path === constraints.constraintPath &&
      g.sha256 === constraints.constraintHash,
  ),
);
const snapshot = structuredClone(base.full.renderSnapshot),
  drawable = snapshot.payload.drawables.find(
    (d: { animation?: unknown }) => d.animation,
  );
snapshot.payload.drawables = [drawable];
snapshot.tick = 0;
drawable.animation = binding;
drawable.constraints = constraints;
snapshot.payload.cameras = [
  {
    id: 'camera:ik',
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
  binding,
  constraints,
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
  JSON.stringify({
    root: project,
    snapshot,
    constraintId: definition.constraints[0].id,
  }),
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
const ar={...resource,binding:f.binding,constraints:f.constraints,data:f.animation};
const drawable=f.snapshot.payload.drawables[0];
function render(){ar.constraints=drawable.constraints;ar.key=animationResourceKey(ar);drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'WebGL error');return {pixels,png:canvas.toDataURL()};}
delete drawable.constraints;const plain=render();drawable.constraints=f.constraints;const ik=render();
const differences=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0);
check(differences(plain.pixels,ik.pixels)>100,'IK did not alter rendered mesh');
const c=f.animation.constraints.definition.constraints[0];
drawable.constraints={...f.constraints,overrides:[{id:c.id,target:[-0.6,1.3,0],pole:c.pole,weight:1,enabled:true}]};const moved=render();
check(differences(ik.pixels,moved.pixels)>100,'Dynamic target did not update same-tick cache');
disposeWebGl3D(canvas);const rebuilt=render();check(differences(moved.pixels,rebuilt.pixels)===0,'Reconstruction changed pixels');
drawable.constraints={...f.constraints,constraintHash:'0'.repeat(64)};let rejected=false;try{render()}catch{rejected=true}check(rejected,'Stale binding accepted');
window.result={status:'PASS',frames:[{name:'plain',png:plain.png},{name:'ik',png:ik.png},{name:'target-moved',png:moved.png}],dynamicSameTick:true,reconstructedExact:true,staleRejected:true};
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
  'PASS Studio IK WebGL deformation, dynamic target, guarded resources and reconstruction: ' +
    output,
);
