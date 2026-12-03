import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { build } from 'vite';
import electron from 'electron';
import { buildModelArtifact } from '../studio/model/model-build.ts';
import type { ControlMesh } from '../studio/model/control-mesh.ts';

// Engine fixture, not a Copilot-authored character or a likeness acceptance sample.
const mesh: ControlMesh = {
  schemaVersion: '1.0.0',
  vertices: [],
  edges: [],
  faces: [],
};
const sections = [
  [0, 0.8, 0.32],
  [0.2, 1, 0.36],
  [0.42, 0.85, 0.3],
  [0.65, 0.3, 0.22],
  [0.8, 0.23, 0.2],
  [1, 0.23, 0.2],
  [1.12, 0.36, 0.3],
  [1.38, 0.44, 0.35],
  [1.7, 0.4, 0.33],
  [1.86, 0.22, 0.22],
];
const segments = 12;
sections.forEach(([y, x, z], ring) => {
  for (let j = 0; j < segments; j++) {
    const angle = (j / segments) * Math.PI * 2;
    mesh.vertices.push({
      id: `vertex:ring-${ring}-${j}`,
      position: [x * Math.cos(angle), y, z * Math.sin(angle)],
    });
  }
});
const edgeMap = new Map<string, string>();
function face(id: string, vertices: string[]) {
  const edges = vertices.map((a, i) => {
    const b = vertices[(i + 1) % vertices.length],
      key = JSON.stringify([a, b].sort());
    let edge = edgeMap.get(key);
    if (!edge) {
      edge = `edge:surface-${mesh.edges.length}`;
      edgeMap.set(key, edge);
      mesh.edges.push({ id: edge, vertices: [a, b] });
    }
    return edge;
  });
  mesh.faces.push({ id, vertices, edges });
}
for (let r = 0; r < sections.length - 1; r++)
  for (let j = 0; j < segments; j++) {
    const k = (j + 1) % segments;
    face(`face:ring-${r}-${j}`, [
      `vertex:ring-${r}-${j}`,
      `vertex:ring-${r + 1}-${j}`,
      `vertex:ring-${r + 1}-${k}`,
      `vertex:ring-${r}-${k}`,
    ]);
  }
face(
  'face:bottom',
  Array.from({ length: segments }, (_, j) => `vertex:ring-0-${j}`),
);
face(
  'face:top',
  Array.from(
    { length: segments },
    (_, j) => `vertex:ring-${sections.length - 1}-${j}`,
  ).reverse(),
);
const recipe = {
  schemaVersion: '1.1.0',
  generatorVersion: 'forgepilot-static-2',
  modelId: 'model:continuous-surface-fixture',
  name: 'Continuous shoulder-neck-head fixture',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    {
      id: 'material:clay',
      name: 'Neutral clay',
      baseColor: [0.55, 0.55, 0.55, 1],
    },
  ],
  parts: [
    {
      id: 'part:continuous-surface',
      name: 'Continuous surface',
      parentId: null,
      materialId: 'material:clay',
      geometry: { kind: 'controlMesh', mesh, shading: 'flat', subdivision: 0 },
      transform: {
        translation: [0, 0, 0],
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};
const root = resolve('.'),
  directory = mkdtempSync(join(root, 'artifacts', 'p42-surface-preview-'));
const variants = ['control-flat', 'control-smooth', 'subdivision-smooth'].map(
  (name, index) => {
    const value = structuredClone(recipe);
    value.parts[0].geometry.shading = index ? 'smooth' : 'flat';
    value.parts[0].geometry.subdivision = index === 2 ? 2 : 0;
    const source = JSON.stringify(value, null, 2);
    writeFileSync(join(directory, `${name}.model.json`), source);
    return { name, geometry: buildModelArtifact(source).geometry };
  },
);
assert.deepEqual(
  variants[0].geometry.meshes[0].positions,
  variants[1].geometry.meshes[0].positions,
);
assert(variants[2].geometry.triangleCount > variants[1].geometry.triangleCount);
writeFileSync(join(directory, 'variants.json'), JSON.stringify(variants));
writeFileSync(
  join(directory, 'index.html'),
  '<html><body style="margin:0;background:#16191d"><canvas width="640" height="640"></canvas><script type="module" src="/fixture.ts"></script></body></html>',
);
writeFileSync(
  join(directory, 'fixture.ts'),
  `
import {ModelPreviewRenderer,fitModelCamera} from ${JSON.stringify(resolve('studio/electron/renderer/model-preview-renderer.ts').replaceAll('\\', '/'))};
import variants from './variants.json';
const canvas=document.querySelector('canvas'),renderer=new ModelPreviewRenderer(canvas);
const base=fitModelCamera(variants[0].geometry);base.distance*=.72;
window.render=(index,yaw)=>{
  renderer.setGeometry(variants[index].geometry);renderer.draw({...base,yaw,pitch:.12},640,640);
  const gl=canvas.getContext('webgl2');const bytes=new Uint8Array(640*640*4);gl.readPixels(0,0,640,640,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
  let occupied=0,hash=2166136261;
  for(let i=0;i<bytes.length;i++){hash=Math.imul(hash^bytes[i],16777619);if(i%4===3&&bytes[i])occupied++;}
  return {occupied,hash:hash>>>0,error:gl.getError()};
};window.ready=true;
`,
);
await build({
  configFile: false,
  root: directory,
  base: './',
  logLevel: 'warn',
  build: { outDir: join(directory, 'dist') },
});
writeFileSync(
  join(directory, 'runner.cjs'),
  `
const {app,BrowserWindow}=require('electron'),assert=require('node:assert/strict'),fs=require('fs');
app.setPath('userData',${JSON.stringify(join(directory, 'profile'))});
app.whenReady().then(async()=>{const w=new BrowserWindow({width:640,height:640,useContentSize:true,show:false});try{
await w.loadFile(${JSON.stringify(join(directory, 'dist/index.html'))});
const run=s=>w.webContents.executeJavaScript(s);assert(await run('window.ready'));
const evidence=[];
for(const [view,yaw] of [['front',0],['three-quarter',.7],['side',Math.PI/2]]){
 const results=[];
 for(let index=0;index<3;index++){
  const metrics=await run('window.render('+index+','+yaw+')');assert.equal(metrics.error,0);assert(metrics.occupied>10000);results.push(metrics);
  await new Promise(resolve=>setTimeout(resolve,100));
  fs.writeFileSync(${JSON.stringify(directory)}+'/'+view+'-'+index+'.png',(await w.webContents.capturePage()).toPNG());
 }
 assert.notEqual(results[0].hash,results[1].hash,'smooth shading must visibly affect pixels');
 assert.notEqual(results[1].hash,results[2].hash,'subdivision must visibly affect pixels');
 evidence.push({view,results});
}
fs.writeFileSync(${JSON.stringify(join(directory, 'evidence.json'))},JSON.stringify(evidence,null,2));
console.log(JSON.stringify({gate:'P42 production surface preview',result:'passed',views:3,variants:3}));w.destroy();app.exit(0);
}catch(e){console.error(e);w.destroy();app.exit(1);}});
`,
);
const result = spawnSync(
  electron as unknown as string,
  [join(directory, 'runner.cjs')],
  { encoding: 'utf8', windowsHide: true, timeout: 60000 },
);
assert.equal(result.status, 0, result.stdout + result.stderr);
console.log(result.stdout);
console.log(JSON.stringify({ evidence: directory }));
