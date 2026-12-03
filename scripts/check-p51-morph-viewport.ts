import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { callImportMcp } from './fixtures/check-import-mcp-preview.ts';
import { buildAnimationResourcePreview } from '../studio/animation/animation-resource-preview.ts';
import { buildModelResourcePreview } from '../studio/model/model-resource-preview.ts';
import { projectSceneToRenderSnapshot } from '../studio/presentation/runtime-projection.ts';
import { exportModelGlb } from '../studio/model/model-glb.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';
import { modelPartTransforms } from '../studio/model/model-geometry.ts';
const base = JSON.parse(readFileSync(process.argv[2], 'utf8')),
  output = mkdtempSync(resolve('artifacts/p51-morph-viewport-')),
  root = join(output, 'project');
cpSync(base.root, root, {
  recursive: true,
  filter: (p) => !p.split(/[\\/]/).some((s) => s === '.git' || s === '.aigame'),
});
const read = (p: string) => readFileSync(join(root, p), 'utf8'),
  hash = (s: string | Uint8Array) =>
    createHash('sha256').update(s).digest('hex');
const source = JSON.parse(read(base.info.animationPath)),
  m = base.info.morphResources[0],
  assets = JSON.parse(read('assets/asset-manifest.json')).assets,
  asset = assets.find((a: { id: string }) => a.id === base.args.resourceId);
const transformed = process.argv.includes('--part-transforms');
const expression = process.argv.includes('--expression');
if (transformed) {
  // Disposable test asset setup. Model source remains authoritative; use the
  // production exporter so real baked geometry and semantic mappings agree.
  const recipe = parseModelRecipe(read(base.info.modelPath));
  const part = recipe.parts.find((p) => p.id === m.meshPartId)!;
  recipe.parameters.push(
    { id: 'parameter:morph-scale', value: 0.7 },
    { id: 'parameter:morph-step', value: { op: 'add', left: 1, right: 0.25 } },
  );
  const angle = Math.PI / 4;
  part.transform = {
    translation: [0.2, -0.2, 0],
    rotation: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
    scale: [{ parameter: 'parameter:morph-scale' }, 1.2, 1],
  };
  part.parentId = 'part:morph-frame-parent';
  part.array = {
    instanceIds: ['part:morph-copy'],
    step: [{ parameter: 'parameter:morph-step' }, 0, 0],
  };
  recipe.parts.push({
    id: part.parentId,
    name: 'Transform parent',
    parentId: null,
    materialId: part.materialId,
    geometry: { kind: 'box', size: [0.01, 0.01, 0.01] },
    transform: {
      translation: [-0.2, 0, 0],
      rotation: [0, 0, Math.sin(-Math.PI / 12), Math.cos(-Math.PI / 12)],
      scale: [1.1, 0.8, 1],
    },
  });
  const text = JSON.stringify(recipe, null, 2) + '\n';
  writeFileSync(join(root, base.info.modelPath), text);
  const glb = exportModelGlb(text, undefined, undefined, {
    includeSourceVertexIds: true,
  });
  writeFileSync(join(root, asset.path), glb.bytes);
  asset.sha256 = glb.sha256;
  asset.source.sourceHash = glb.sourceHash;
  const manifest = JSON.parse(read('assets/asset-manifest.json'));
  manifest.assets = assets;
  writeFileSync(
    join(root, 'assets/asset-manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  const morphSource = JSON.parse(read(m.path));
  morphSource.meshSourceHash = glb.sourceHash;
  morphSource.targets[0].deltas[0].normal = [0.2, 0.1, 0];
  morphSource.targets[0].deltas[0].tangent = [0, 0.15, 0.05];
  writeFileSync(
    join(root, m.path),
    JSON.stringify(morphSource, null, 2) + '\n',
  );
  writeFileSync(
    join(output, 'part-frames.json'),
    JSON.stringify(
      {
        model: recipe,
        expected: Object.fromEntries(modelPartTransforms(recipe)),
      },
      null,
      2,
    ),
  );
}
const binding = {
  schemaVersion: m.meshBindingId ? '1.5.0' : '1.0.0',
  descriptorPath: m.meshBindingId ? null : base.info.descriptorPath,
  sourcePath: base.info.animationPath,
  ...(m.meshBindingId
    ? { meshBindingId: m.meshBindingId }
    : { skinId: m.skinId }),
  state: {
    schemaVersion: '1.0.0',
    instanceId: 'animation-instance:face',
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
const morph = {
  schemaVersion: '1.0.0',
  morphPath: m.path,
  morphHash: hash(read(m.path)),
  sourceHash: hash(read(base.info.animationPath)),
  modelHash: hash(read(base.info.modelPath)),
  weights: {},
};
const scenePath = 'scenes/main.game.json',
  scene = JSON.parse(read(scenePath));
scene.space = '3d';
scene.objects = [
  {
    id: 'object:face',
    name: 'Original expression triangle',
    enabled: true,
    visible: true,
    locked: false,
    parentId: null,
    order: 0,
    components: [
      {
        id: 'component:transform',
        type: 'core:transform3d',
        enabled: true,
        data: {
          position: { x: 0, y: 0, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          scale: { x: 1, y: 1, z: 1 },
        },
      },
      {
        id: 'component:mesh',
        type: 'render:mesh3d',
        enabled: true,
        data: { mesh: asset.id, animation: binding },
      },
    ],
  },
];
writeFileSync(join(root, scenePath), JSON.stringify(scene, null, 2) + '\n');
const before = read(scenePath),
  args = {
    scene: scenePath,
    objectId: 'object:face',
    componentId: 'component:mesh',
    morph,
  };
type Proposal = { id: string; proposalHash: string };
const proposal = callImportMcp<Proposal>(root, 'change.propose', {
  summary: 'Bind morph playback',
  operations: [{ command: 'scene.mesh.morph', input: args }],
});
assert.equal(read(scenePath), before);
callImportMcp(root, 'change.apply', proposal);
const bound = read(scenePath);
assert.deepEqual(JSON.parse(bound).objects[0].components[1].data.morph, morph);
const undo = callImportMcp<Proposal>(root, 'change.propose_rollback', {
  id: proposal.id,
  expectedProposalHash: proposal.proposalHash,
  summary: 'Undo morph scene binding',
});
callImportMcp(root, 'change.apply', undo);
assert.equal(read(scenePath), before);
const rebind = callImportMcp<Proposal>(root, 'scene.mesh.morph', args);
callImportMcp(root, 'change.apply', rebind);
assert.equal(read(scenePath), bound);
const input = {
  projectRoot: root,
  requestId: 'morph_viewport',
  inspectorExecutable: resolve('target/debug/ai-game-player.exe'),
  resourceId: asset.id,
  expectedArtifactHash: asset.sha256,
};
const model = buildModelResourcePreview({ ...input, kind: 'resource-preview' }),
  request = {
    ...input,
    kind: 'animation-resource-preview' as const,
    expectedSourceHash: morph.sourceHash,
    binding,
    morph,
  };
const animation = buildAnimationResourcePreview(request);
if (transformed) {
  assert.equal(animation.parts.length, 2, 'Original plus array instance');
  const matrices = modelPartTransforms(
    parseModelRecipe(read(base.info.modelPath)),
  );
  const expected = [matrices.get(m.meshPartId), matrices.get('part:morph-copy')]
    .map((m) => JSON.stringify(m))
    .sort();
  assert.deepEqual(
    animation.parts.map((p) => JSON.stringify(p.morphPartTransform)).sort(),
    expected,
  );
}
assert(animation.morph);
assert(
  animation.guards.some(
    (g) => g.path === m.path && g.sha256 === morph.morphHash,
  ),
);
for (const field of ['sourceHash', 'modelHash', 'morphHash'])
  assert.throws(
    () =>
      buildAnimationResourcePreview({
        ...request,
        morph: { ...morph, [field]: '0'.repeat(64) },
      }),
    /STALE/,
  );
assert.throws(
  () =>
    buildAnimationResourcePreview({
      ...request,
      morph: { ...morph, weights: { 'morph-target:missing': 1 } },
    }),
  /TARGET/,
);
const projected = projectSceneToRenderSnapshot({
  scene: JSON.parse(bound),
  assets,
  tick: 0,
});
assert.deepEqual(projected.payload.drawables[0].morph, morph);
const snapshot = {
  ...projected,
  payload: {
    ...projected.payload,
    lights: [
      {
        id: 'light:morph',
        objectId: 'object:light',
        kind: 'directional',
        ambientIntensity: 0.5,
        color: [1, 1, 1, 1],
        intensity: expression ? 1.6 : 3,
        direction: [0, 0, -1],
      },
    ],
    cameras: [
      {
        id: 'camera:morph' as never,
        space: '3d',
        primary: true,
        transform3d: {
          position: expression
            ? [0, -0.12, 3.2]
            : transformed
              ? [-0.1, 1, 5]
              : [-0.4, 0.8, 3],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
        near: 0.01,
        far: 100,
        verticalFovRadians: Math.PI / 3,
        clearColor: [0.03, 0.05, 0.075, 1],
      },
    ],
  },
};
const fixture = {
  expression,
  asset,
  binding,
  morph,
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
writeFileSync(
  join(output, 'native-fixture.json'),
  JSON.stringify({
    root,
    snapshot,
    peakTick: expression ? 30 : 60,
    expression,
  }),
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
try{
f.animation.parts.forEach(p=>p.vertexBytes=new Uint8Array(p.vertexBytes));
f.model.preview.images.forEach(i=>i.bytes=new Uint8Array(i.bytes));const textures=await loadImportedModelTextures({images:f.model.preview.images,textures:f.model.preview.draw.textures},new AbortController().signal);
const resource={resourceId:f.asset.id,expectedArtifactHash:f.asset.sha256,key:f.asset.id+'@'+f.asset.sha256,status:'ready',data:f.model,textures},ar={...resource,binding:f.binding,morph:f.morph,data:f.animation},drawable=f.snapshot.payload.drawables[0];
function render(){ar.binding=drawable.animation;ar.morph=drawable.morph;ar.animationLod=drawable.animationLod;ar.key=animationResourceKey(ar);drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:[ar]});const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'WebGL error');return {pixels,png:canvas.toDataURL()};}
const diff=(a,b)=>a.reduce((n,v,i)=>n+(v!==b[i]?1:0),0),rest=render();f.snapshot.tick=f.expression?30:60;const moved=render();check(diff(rest.pixels,moved.pixels)>100,'Morph did not change pixels');
drawable.animation.state={...drawable.animation.state,playing:false,positionTick:0,anchorTick:f.snapshot.tick};const seek=render();check(diff(rest.pixels,seek.pixels)===0,'Seek mismatch');
const id=f.animation.morph.definition.targets[0].id;drawable.morph={...drawable.morph,weights:{[id]:1}};const override=render();check(diff(moved.pixels,override.pixels)===0,'Override mismatch');
disposeWebGl3D(canvas);const rebuilt=render();check(diff(override.pixels,rebuilt.pixels)===0,'Rebuild mismatch');drawable.morph={...drawable.morph,morphHash:'0'.repeat(64)};let rejected=false;try{render()}catch{rejected=true;}check(rejected,'Stale morph accepted');
const expressionFrames=[];
if(f.expression){drawable.morph={...drawable.morph,morphHash:f.morph.morphHash};for(const target of f.animation.morph.definition.targets){drawable.morph.weights={[target.id]:1};const frame=render();check(diff(rest.pixels,frame.pixels)>100,'Expression did not change geometry: '+target.name);expressionFrames.push({name:'expression-'+target.name.replaceAll(' ','-').toLowerCase(),png:frame.png});}}
let lodReport;
if(${process.argv.includes('--lod')}) {
  drawable.morph=structuredClone(f.morph);drawable.morph.weights={};
  drawable.animation.state={...drawable.animation.state,playing:true,positionTick:0,anchorTick:0};
  const originalState=JSON.stringify(drawable.animation.state);
  f.snapshot.tick=8;const exact8=render();f.snapshot.tick=15;const exact15=render();
  const policy={schemaVersion:'1.0.0',id:'animation-lod:visual',levels:[{id:'lod-level:near',minimumDistance:0,sampleEveryTicks:1},{id:'lod-level:far',minimumDistance:1,sampleEveryTicks:8}]};
  const lod={schemaVersion:'1.0.0',lodPath:'animations/lod/visual.lod.json',lodHash:'d'.repeat(64),sourceHash:f.animation.sourceHash};
  drawable.animationLod=lod;f.animation.animationLod={binding:lod,policy};f.animation.revision+='-lod';
  const held=render();check(diff(held.pixels,exact8.pixels)===0,'LOD held pose differs from full-rate sample');
  check(diff(held.pixels,exact15.pixels)>20,'LOD made no visible change');
  f.snapshot.tick=9;const sameInterval=render();check(diff(sameInterval.pixels,held.pixels)===0,'LOD interval unstable');
  disposeWebGl3D(canvas);const recreated=render();check(diff(recreated.pixels,held.pixels)===0,'LOD recreate differs');
  f.snapshot.tick=16;const next=render();check(diff(next.pixels,held.pixels)>20,'LOD boundary did not advance');
  check(JSON.stringify(drawable.animation.state)===originalState,'LOD modified authoritative playback');
  f.snapshot.tick=15;policy.levels[1].minimumDistance=100;const near=render();check(diff(near.pixels,exact15.pixels)===0,'Near LOD differs from full-rate');
  expressionFrames.push({name:'lod-held',png:held.png},{name:'lod-full-rate',png:exact15.png});
  lodReport={heldPixelsExact:true,visibleChangedChannels:diff(held.pixels,exact15.pixels),intervalStable:true,rebuildExact:true,boundaryAdvanced:true,nearFullRate:true,playbackUnchanged:true};
  delete drawable.animationLod;delete f.animation.animationLod;
}
let batchReport;
if(${process.argv.includes('--batch')}) {
  drawable.morph=structuredClone(f.morph);
  const originalDraw=structuredClone(drawable);
  f.snapshot.payload.drawables=[0,1,2].map(i=>{const d=structuredClone(originalDraw);d.id='component:batch-'+i;d.objectId='object:batch-'+i;d.transform3d.position[0]=(i-1)*1.5;d.animation.state={...d.animation.state,instanceId:'animation-instance:batch-'+i,playing:false,positionTick:i===2?30:0};return d;});
  f.snapshot.payload.cameras[0].transform3d.position[2]*=1.3;
  const batchRender=(enabled)=>{disposeWebGl3D(canvas);let stats;
    const ars=f.snapshot.payload.drawables.map(d=>{const a={...ar,binding:d.animation,morph:d.morph};a.key=animationResourceKey(a);return a;});
    drawWebGl3D({canvas,snapshot:f.snapshot,width:640,height:480,pixelRatio:1,modelResources:[resource],animationResources:ars,animationBatch:{enabled,onStats:s=>stats=s}});
    const gl=canvas.getContext('webgl2'),pixels=new Uint8Array(640*480*4);gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,pixels);check(gl.getError()===gl.NO_ERROR,'Batch WebGL error');return {pixels,png:canvas.toDataURL(),stats};};
  const uncached=batchRender(false),batched=batchRender(true),again=batchRender(true);
  check(uncached.stats.sampled===3&&uncached.stats.reused===0,'Uncached work count');
  check(batched.stats.sampled===2&&batched.stats.reused===1,'Batch work count');
  check(diff(uncached.pixels,batched.pixels)===0&&diff(batched.pixels,again.pixels)===0,'Batch pixels or rebuild changed');
  f.snapshot.payload.drawables[1].animation.state.animationId='animation:invalid';let invalid=false;try{batchRender(true)}catch{invalid=true;}check(invalid,'Invalid cached peer accepted');
  expressionFrames.push({name:'batch-uncached',png:uncached.png},{name:'batch-cached',png:batched.png});
  batchReport={...batched.stats,uncachedPixelsExact:true,rebuildPixelsExact:true,invalidPeerRejected:true};
}
window.result={passed:true,lodReport,batchReport,motionChannels:diff(rest.pixels,moved.pixels),seekExact:true,overrideExact:true,rebuildExact:true,staleRejected:true,frames:[{name:'rest',png:rest.png},{name:'morph-motion',png:moved.png},...expressionFrames]};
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
  `PASS morph scene transaction, projection and actual WebGL viewport: ${output}`,
);
