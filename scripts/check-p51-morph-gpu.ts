import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import electron from 'electron';
import { compileAnimationMorphGpuInput } from '../studio/animation/animation-morph-gpu-input.ts';
import type { AnimationMorphSet } from '../studio/animation/animation-morph.ts';
const root = mkdtempSync(resolve('artifacts/p51-morph-gpu-'));
const set: AnimationMorphSet = {
  schemaVersion: '1.0.0',
  id: 'morph-set:seam',
  animationId: 'animation:seam',
  meshResourceId: 'mesh:seam',
  meshPartId: 'part:seam',
  meshSourceHash: 'a'.repeat(64),
  tracks: [],
  targets: [
    {
      id: 'morph-target:expression',
      name: 'Expression',
      defaultWeight: 0,
      deltas: [
        {
          vertexId: 'vertex:a',
          position: [1, 0, 0],
          normal: [0, 1, 0],
          tangent: [0, 0, 1],
        },
      ],
    },
  ],
};
const base = new Uint8Array(3 * 128),
  view = new DataView(base.buffer),
  vertexIds = ['vertex:a', 'vertex:a', 'vertex:b'];
for (let i = 0; i < 3; i++) {
  const normal = i === 1 ? [0, 1, 0] : [0, 0, 1],
    values = [
      i < 2 ? 1 : 0,
      0,
      0,
      1,
      ...normal,
      0,
      1,
      0,
      0,
      i === 1 ? -1 : 1,
      ...normal,
      0,
    ];
  values.forEach((v, j) => view.setFloat32(i * 128 + j * 4, v, true));
  view.setFloat32(i * 128 + 80, 1, true);
}
const palette = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const normalize = (v: number[]) => {
    const length = Math.hypot(...v);
    return v.map((n) => n / length);
  },
  rotate = (v: number[]) => [-v[1], v[0], v[2]];
const apply = compileAnimationMorphGpuInput(set),
  baseBefore = base.slice();
const samples = [
  -0.5,
  ...Array.from({ length: 61 }, (_, i) => i / 60),
  1.5,
  0,
  0.5,
].map((w) => {
  const weights = { 'morph-target:expression': w },
    vertexBytes = apply(base, vertexIds, weights);
  const n = normalize([0, w, 1]),
    t = normalize([1, (-w * w) / (1 + w * w), (w * w * w) / (1 + w * w)]),
    t2 = normalize([1, 0, w]);
  const expected = [
    [
      ...rotate([1 + w, 0, 0]),
      1,
      ...rotate(n),
      1,
      ...rotate(t),
      1,
      ...rotate(n),
      0,
    ],
    [...rotate([1 + w, 0, 0]), 1, -1, 0, 0, 1, ...rotate(t2), -1, -1, 0, 0, 0],
    [0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1, 0],
  ];
  for (let i = 0; i < 3; i++)
    assert.deepEqual(
      vertexBytes.slice(i * 128 + 64, (i + 1) * 128),
      base.slice(i * 128 + 64, (i + 1) * 128),
    );
  assert.deepEqual(base, baseBefore);
  return { weights, vertexBytes: [...vertexBytes], expected };
});
assert.throws(
  () => apply(base, vertexIds, { 'morph-target:unknown': 1 }),
  /WEIGHT/,
);
assert.throws(() => apply(base.slice(1), vertexIds, {}), /MAPPING/);
assert.throws(
  () => apply(base, vertexIds, { 'morph-target:expression': NaN }),
  /WEIGHT/,
);
assert.throws(
  () => apply(base, vertexIds, { 'morph-target:expression': -1 }),
  /DIRECTION/,
);
const fixture = {
  targets: set.targets,
  base: [...base],
  vertexIds,
  palette,
  samples,
};
writeFileSync(join(root, 'fixture.json'), JSON.stringify(fixture));
writeFileSync(
  join(root, 'index.html'),
  '<canvas></canvas><script type="module" src="./renderer.js"></script>',
);
writeFileSync(
  join(root, 'renderer.ts'),
  `
import {WebGlSkinner} from ${JSON.stringify(resolve('studio/electron/renderer/webgl-animation-skinner.ts').replaceAll('\\', '/'))};
import {compileAnimationMorphGpuInput} from ${JSON.stringify(resolve('studio/animation/animation-morph-gpu-input.ts').replaceAll('\\', '/'))};
const f=${JSON.stringify(fixture)},set=${JSON.stringify(set)};
try {
 const gl=document.querySelector('canvas').getContext('webgl2');if(!gl)throw Error('No WebGL2');
 const oldBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,oldBuffer);
 const base=new Uint8Array(f.base),palette=new Uint8Array(new Float32Array(f.palette).buffer),apply=compileAnimationMorphGpuInput(set),skin=new WebGlSkinner(gl,base,1);
 for(const sample of f.samples){const input=apply(base,f.vertexIds,sample.weights);skin.update(palette,input);const output=skin.read();sample.expected.forEach((v,i)=>v.forEach((x,j)=>{if(Math.abs(output[i*16+j]-x)>2e-5)throw Error('Corner '+i+' field '+j+': '+output[i*16+j]+' != '+x);}));if(gl.getParameter(gl.ARRAY_BUFFER_BINDING)!==oldBuffer)throw Error('Array buffer state leaked');}
 const bad=base.slice();new DataView(bad.buffer).setFloat32(80,.5,true);let rejected=false;try{skin.update(palette,bad);}catch{rejected=true;}if(!rejected)throw Error('Morph replaced influence');
 skin.update(palette,base);if(Math.abs(skin.read()[1]-1)>1e-6)throw Error('Reset did not restore base');skin.dispose();
 const rebuilt=new WebGlSkinner(gl,base,1);rebuilt.update(palette,apply(base,f.vertexIds,f.samples[0].weights));const restored=rebuilt.read();f.samples[0].expected.forEach((v,i)=>v.forEach((x,j)=>{if(Math.abs(restored[i*16+j]-x)>2e-5)throw Error('Rebuild mismatch');}));rebuilt.dispose();
 if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');const ext=gl.getExtension('WEBGL_debug_renderer_info');window.result={passed:true,samples:f.samples.length,seamCorners:true,directions:true,morphBeforeSkin:true,resetAndRebuild:true,renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};
}catch(e){window.result={passed:false,message:String(e),stack:e.stack};}
`,
);
await build({
  entryPoints: [join(root, 'renderer.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  outfile: join(root, 'renderer.js'),
  logLevel: 'error',
});
writeFileSync(
  join(root, 'main.cjs'),
  `const {app,BrowserWindow}=require('electron'),fs=require('node:fs');app.setPath('userData',${JSON.stringify(join(root, 'user-data'))});app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,focusable:false,webPreferences:{contextIsolation:true,sandbox:true}});try{await win.loadFile(${JSON.stringify(join(root, 'index.html'))});let result;for(let i=0;i<300;i++){result=await win.webContents.executeJavaScript('window.result');if(result)break;await new Promise(r=>setTimeout(r,30));}fs.writeFileSync(${JSON.stringify(join(root, 'result.json'))},JSON.stringify(result,null,2));console.log(JSON.stringify(result));win.destroy();app.exit(result?.passed?0:1);}catch(e){console.error(e);win.destroy();app.exit(1);}});`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(root, 'main.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
writeFileSync(join(root, 'electron.log'), result.stdout + result.stderr);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(`PASS morph pre-skin GPU corner stage: ${root}\n${result.stdout}`);
