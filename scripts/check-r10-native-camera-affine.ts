import { Ajv2020 } from 'ajv/dist/2020.js';
import { drawableBounds } from '../studio/workspace/runtime-observation-service.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { build } from 'esbuild';
import electronPath from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { cameraViewBasis2d } from '../studio/presentation/native-camera2d.ts';

const dpi = Number(process.env.R10_CAMERA_DPI ?? '1');
assert([1, 1.5].includes(dpi));
const validate = new Ajv2020({ strict: false, allErrors: true }).compile(
  JSON.parse(readFileSync('schemas/runtime-projection.schema.json', 'utf8')),
);
const repo = resolve('.'),
  evidence = resolve('artifacts/r10-native-camera-affine-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const project = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
}).createProject({
  parentDirectory: output,
  name: 'Camera',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (path: string, value: unknown) =>
  writeFileSync(join(project.root, path), JSON.stringify(value));
const read = (path: string) =>
  JSON.parse(readFileSync(join(project.root, path), 'utf8'));
const transform = (x: number, y: number, rotation = 0, sx = 1) => ({
  id: 'instance:t',
  type: 'core:transform2d',
  enabled: true,
  data: { position: { x, y }, rotation, scale: { x: sx, y: 1 } },
});
const object = (
  id: string,
  components: unknown[],
  parentId: string | null = null,
) => ({
  id,
  name: id,
  parentId,
  components,
  enabled: true,
  visible: true,
  order: 0,
});
const scene = read('scenes/main.game.json');
scene.objects = [
  object('obj:actor', [
    transform(5, 3),
    {
      id: 'instance:s',
      type: 'render:shape2d',
      enabled: true,
      data: {
        shape: 'rectangle',
        size: { x: 4, y: 2 },
        color: '#ff0000',
        layer: 1,
      },
    },
  ]),
  object('obj:parent', [transform(2, 1, 0, 2)]),
  object(
    'obj:camera',
    [
      transform(0, 0, 45),
      {
        id: 'instance:c',
        type: 'render:camera2d',
        enabled: true,
        data: { zoom: 1, primary: true, clearColor: '#000000' },
      },
    ],
    'obj:parent',
  ),
];
put('scenes/main.game.json', scene);
const manifest = read('scripts/runtime.json');
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: [],
  modules: [{ id: 'sys:module', source: 'scripts/gameplay.ts' }],
  systems: [
    {
      id: 'sys:run',
      module: 'sys:module',
      export: 'run',
      writable: [],
      object_namespace: 'obj',
    },
  ],
});
put('scripts/runtime.json', manifest);
writeFileSync(
  join(project.root, 'scripts/gameplay.ts'),
  `import {defineSystem} from '@aigame/sdk';export const run=defineSystem({onFixedUpdate(c){if(c.tick===0)c.writeField('obj:parent','instance:t','/position/x',4);if(c.tick===1)c.writeField('obj:camera','instance:t','/scale/x',-1);if(c.tick===2)c.writeField('obj:camera','instance:c','/zoom',2);if(c.tick===3)c.writeField('obj:camera','instance:t','/scale/x',0);if(c.tick===4)c.writeField('obj:camera','instance:t','/scale/x',1);}});`,
);
for (const matrix of [
  [0, 0, 0, 0, 0, 0],
  [1, 2, 2, 4, 0, 0],
  [1e-40, 0, 0, 1, 0, 0],
  [1, 0, 0, 1, Infinity, 0],
])
  assert.throws(() => cameraViewBasis2d(matrix), /invertible/);
const binary = resolve('target/debug/ai-game-player.exe');
const session = await NativeProjectSession.open(
  project.root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
try {
  const diagnostic = () => session.renderDiagnostic;
  assert.equal(diagnostic(), undefined);
  const frames = [session.renderSnapshot(1, 0)!],
    checkpoints = [await session.checkpoint()];
  for (let tick = 0; tick < 3; tick++) {
    const converted = session.renderWork.convertedObjects;
    assert.equal((await session.advance([[]])).failure, null);
    assert.equal(diagnostic(), undefined);
    const frame = session.renderSnapshot(1, tick + 1)!;
    assert.strictEqual(
      frame.payload.drawables[0],
      frames[0]!.payload.drawables[0],
    );
    assert(session.renderWork.convertedObjects - converted <= 2);
    frames.push(frame);
    checkpoints.push(await session.checkpoint());
  }
  assert.equal((await session.advance([[]])).failure, null);
  assert.equal(diagnostic()?.code, 'NATIVE_CAMERA_MATRIX_INVALID');
  assert.equal(session.renderSnapshot(1, 4), undefined);
  assert.equal((await session.advance([[]])).failure, null);
  assert.equal(diagnostic(), undefined);
  const built = await new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: binary,
    engineVersion: 'test',
  }).build('development');
  const player = (args: string[]) => {
    const result = spawnSync(binary, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 45000,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  // Independent analytic oracle: inverse of parent scale(2,1) * child rotation(45).
  const golden = frames.map((_, i) => {
    const cx = i === 0 ? 2 : 4,
      reflected = i >= 2 ? -1 : 1,
      zoom = i >= 3 ? 2 : 1;
    return [
      [3, 2],
      [7, 2],
      [7, 4],
      [3, 4],
    ].map(([x, y]) => [
      480 +
        ((reflected * ((x! - cx) / 2 + y! - 1) * Math.SQRT1_2 * 640) / 18) *
          zoom,
      320 - (((-(x! - cx) / 2 + y! - 1) * Math.SQRT1_2 * 640) / 18) * zoom,
    ]);
  });
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i]!;
    assert(validate(frame), JSON.stringify(validate.errors));
    const xs = golden[i]!.map((p) => p[0]!),
      ys = golden[i]!.map((p) => p[1]!);
    const expectedBounds = [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs) - Math.min(...xs),
      Math.max(...ys) - Math.min(...ys),
    ];
    const observedBounds = drawableBounds(
      frame.payload.drawables[0]!,
      frame.payload.cameras[0],
      [960, 640],
    );
    observedBounds.forEach((value, j) =>
      assert(Math.abs(value - expectedBounds[j]!) <= 0.001),
    );
    const request = join(output, `request-${i}.json`),
      observed = join(output, `player-${i}.json`),
      snapshot = join(output, `snapshot-${i}.json`);
    writeFileSync(request, JSON.stringify({ ticks: i }));
    player([
      '--package',
      join(built.outputDirectory, 'game/player-package.json'),
      '--observe-runtime',
      observed,
      '--request',
      request,
    ]);
    const result = JSON.parse(readFileSync(observed, 'utf8'));
    assert.deepEqual(result.checkpoint, checkpoints[i]);
    assert.deepEqual(result.renderSnapshot.payload, frames[i]!.payload);
    writeFileSync(snapshot, JSON.stringify(result.renderSnapshot));
    player([
      '--render-snapshot',
      snapshot,
      '--asset-root',
      join(built.outputDirectory, 'game'),
      '--output',
      join(output, `gpu-${i}.png`),
      '--width',
      '960',
      '--height',
      '640',
    ]);
  }
  const entry = `import React from 'react';import{createRoot}from'react-dom/client';import{EngineViewport}from ${JSON.stringify(join(repo, 'studio/electron/renderer/EngineViewport.tsx'))};window.aiGameStudio={workspace:{onExternalChange:()=>()=>{}}};const frames=${JSON.stringify(frames)};for(const f of frames)for(const d of f.payload.drawables)d.inputAction='fixture:shape';window.inputs=[];const root=createRoot(document.getElementById('root'));window.showIndex=i=>root.render(<EngineViewport snapshot={frames[i]} mode="game" showGrid={false} onInput={v=>window.inputs.push(v.action)}/>);window.showIndex(0);`;
  const bundle = await build({
    stdin: { contents: entry, loader: 'tsx', resolveDir: repo },
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  writeFileSync(join(output, 'app.js'), bundle.outputFiles[0]!.text);
  writeFileSync(
    join(output, 'index.html'),
    `<html><head><style>${readFileSync('studio/electron/renderer/styles.css', 'utf8')}html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}#root{width:960px;height:640px}</style></head><body><div id="root"></div><script src="app.js"></script></body></html>`,
  );
  const oracle = `function(canvas,quad){const {width:w,height:h}=canvas,d=canvas.getContext('2d').getImageData(0,0,w,h).data;quad=quad.map(p=>[p[0]*w/960,p[1]*h/640]);let bad=0,red=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const cross=quad.map((a,i)=>{const b=quad[(i+1)%4];return((b[0]-a[0])*(y+.5-a[1])-(b[1]-a[1])*(x+.5-a[0]))/Math.hypot(b[0]-a[0],b[1]-a[1]);});const inside=cross.every(n=>n>=0)||cross.every(n=>n<=0),p=(y*w+x)*4,r=d[p]>250&&d[p+1]<5&&d[p+2]<5;if(r)red++;if(cross.every(n=>Math.abs(n)>1.5)&&r!==inside)bad++;}return{bad,red,w,h};}`;
  const runner = join(output, 'runner.cjs');
  writeFileSync(
    runner,
    `const{app,BrowserWindow}=require('electron');const fs=require('node:fs'),assert=require('node:assert/strict');app.commandLine.appendSwitch('force-device-scale-factor',${JSON.stringify(String(dpi))});app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});const delay=ms=>new Promise(r=>setTimeout(r,ms));app.whenReady().then(async()=>{const win=new BrowserWindow({width:960,height:640,useContentSize:true,show:false,webPreferences:{backgroundThrottling:false}});await win.loadFile(${JSON.stringify(join(output, 'index.html'))});const golden=${JSON.stringify(golden)},results=[];const click=async(x,y)=>{win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});for(let n=0;n<100;n++){const v=await win.webContents.executeJavaScript('window.inputs.splice(0)');if(v.length){assert.equal(v.length,1);return v[0];}await delay(20);}throw Error('pointer timeout');};for(let i=0;i<4;i++){await win.webContents.executeJavaScript('window.showIndex('+i+')');let canvas;for(let n=0;n<100;n++){canvas=await win.webContents.executeJavaScript('(()=>{const c=document.querySelector("canvas[data-engine-viewport=game]");return c?('+${JSON.stringify(oracle)}+')(c,'+JSON.stringify(golden[i])+'):null})()');if(canvas&&canvas.bad===0&&canvas.red>500)break;await delay(30);}assert(canvas&&canvas.bad===0&&canvas.red>500,JSON.stringify({i,canvas}));assert.equal(canvas.w,960*${dpi});assert.equal(canvas.h,640*${dpi});const canvasPng=await win.webContents.executeJavaScript('document.querySelector("canvas[data-engine-viewport=game]").toDataURL("image/png").split(",")[1]');fs.writeFileSync(${JSON.stringify(output)}+'/studio-'+i+'.png',Buffer.from(canvasPng,'base64'));const path=${JSON.stringify(output)}+'/gpu-'+i+'.png';const gpu=await win.webContents.executeJavaScript('(async()=>{const image=new Image();image.src='+JSON.stringify('data:image/png;base64,'+fs.readFileSync(path).toString('base64'))+';await image.decode();const c=document.createElement("canvas");c.width=image.width;c.height=image.height;c.getContext("2d").drawImage(image,0,0);return ('+${JSON.stringify(oracle)}+')(c,'+JSON.stringify(golden[i])+')})()');assert.equal(gpu.bad,0,JSON.stringify({i,gpu}));assert(gpu.red>500);const q=golden[i],x=Math.round(q.reduce((s,p)=>s+p[0],0)/4),y=Math.round(q.reduce((s,p)=>s+p[1],0)/4);assert.equal(await click(x,y),'fixture:shape');assert.equal(await click(Math.ceil(Math.min(...q.map(p=>p[0])))+2,Math.ceil(Math.min(...q.map(p=>p[1])))+2),'pointer:Mouse0');results.push({canvas,gpu});}fs.writeFileSync(${JSON.stringify(join(output, 'pixels.json'))},JSON.stringify(results,null,2));win.destroy();app.exit(0);}).catch(e=>{console.error(e);app.exit(1)});`,
  );
  const syntax = spawnSync(process.execPath, ['--check', runner], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(syntax.status, 0, syntax.stderr);
  const child = spawn(electronPath as unknown as string, [runner], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (c) => (log += c));
  child.stderr.on('data', (c) => (log += c));
  const exit = await new Promise<number | null>((yes, no) => {
    const timer = setTimeout(() => {
      child.kill();
      no(Error('Electron timeout'));
    }, 45000);
    child.once('error', (e) => {
      clearTimeout(timer);
      no(e);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      yes(code);
    });
  });
  writeFileSync(join(output, 'electron.log'), log);
  assert.equal(exit, 0, log);
  const paths = [
    'studio/presentation/native-camera2d.ts',
    'studio/presentation/affine2d-geometry.ts',
    'studio/workspace/runtime-observation-service.ts',
    'schemas/runtime-projection.schema.json',
    'studio/presentation/native-render-projection.ts',
    'studio/electron/renderer/affine2d-shape.ts',
    'studio/electron/renderer/EngineViewport.tsx',
    'crates/player/src/native_camera2d.rs',
    'crates/player/src/native_player.rs',
    'crates/player/src/main.rs',
    'crates/player/src/player.wgsl',
    'crates/player/src/player-sprite.wgsl',
    'docs/testing/R10-NATIVE-CAMERA-AFFINE-v1.json',
    'scripts/check-r10-native-camera-affine.ts',
  ];
  const hash = (p: string) =>
    createHash('sha256').update(readFileSync(p)).digest('hex');
  const result = {
    fixtureRevision: 'native-camera-affine/1',
    dpi,
    result: 'passed',
    output,
    sourceHashes: Object.fromEntries(paths.map((p) => [p, hash(p)])),
    playerBinaryHash: hash(binary),
    pixels: JSON.parse(readFileSync(join(output, 'pixels.json'), 'utf8')),
    checks: [
      'parent shear',
      'camera translation',
      'camera reflection',
      'zoom',
      'immutable actor cache',
      'singular diagnostic and Studio recovery',
      'four exact Studio/Player states',
      'actual Canvas and GPU pixels',
      'actual pointer hit and rejection',
      'schema validated snapshots and AI observation bounds',
    ],
    qualification: 'NOT_RUN',
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({ result: 'passed', output, pixels: result.pixels }),
  );
} finally {
  await session.close();
}
