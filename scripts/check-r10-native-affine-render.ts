import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { build } from 'esbuild';
import electronPath from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { affineShapeGeometry, insideAffineShape } from '../studio/electron/renderer/affine2d-shape.ts';
const repo = resolve('.'),
  evidence = resolve('artifacts/r10-native-affine-render-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Affine',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (p: string, v: unknown) =>
  writeFileSync(join(project.root, p), JSON.stringify(v));
const transform = (x: number, rotation = 0, sx = 1) => ({
  id: 'instance:t',
  type: 'core:transform2d',
  enabled: true,
  data: { position: { x, y: 0 }, rotation, scale: { x: sx, y: 1 } },
});
const object = (
  id: string,
  parentId: string | null,
  components: unknown[],
  order = 0,
) => ({
  id,
  name: id,
  parentId,
  components,
  enabled: true,
  visible: true,
  order,
});
const scene = JSON.parse(
  readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
);
scene.objects = [
  object('obj:root', null, [transform(1, 0, 2)]),
  object(
    'obj:child',
    'obj:root',
    [
      transform(0, 45),
      {
        id: 'instance:shape',
        type: 'render:shape2d',
        enabled: true,
        data: {
          shape: 'rectangle',
          size: { x: 2, y: 2 },
          color: '#ff0000',
          layer: 1,
        },
      },
    ],
    1,
  ),
  object('obj:camera', null, [
    {
      id: 'instance:camera',
      type: 'render:camera2d',
      enabled: true,
      data: { zoom: 1, primary: true, clearColor: '#000000' },
    },
  ]),
];
put('scenes/main.game.json', scene);
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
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
  `import {defineSystem} from '@aigame/sdk';export const run=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.writeField('obj:root','instance:t','/position/x',2);if(ctx.tick===1)ctx.writeObjectState!('obj:root',{...ctx.readObject!('obj:root').local,visible:false});if(ctx.tick===2)ctx.writeObjectState!('obj:root',{...ctx.readObject!('obj:root').local,visible:true,enabled:false});}});`,
);
const runtime = await NativeProjectSession.open(
  project.root,
  resolve('target/debug/game-runtime.exe'),
  { render: true },
);
try {
  assert.equal(runtime.renderDiagnostic, undefined);
  const before = runtime.renderSnapshot(1, 0)!;
  assert.equal(before.payload.drawables.length, 1);
  const first = await runtime.advance([[]]);
  assert.equal(first.failure, null);
  const moved = runtime.renderSnapshot(1, 1)!;
  const saved = await runtime.checkpoint();
  assert.equal(moved.payload.drawables[0]!.transform2d!.position[0], 2);
  const computations = runtime.renderWork.convertedObjects;
  assert.equal((await runtime.advance([[]])).failure, null);
  const hidden = runtime.renderSnapshot(1, 2)!;
  assert.equal(hidden.payload.drawables[0]!.visible, false);
  assert.equal((await runtime.advance([[]])).failure, null);
  assert.equal(runtime.renderWork.convertedObjects, computations + 1);
  assert.equal(runtime.renderSnapshot(1, 3)!.payload.drawables.length, 0);
  assert.equal((await runtime.advance([[]])).failure, null);
  assert.equal(runtime.renderWork.convertedObjects, computations + 1);
  const service = new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: resolve('target/debug/ai-game-player.exe'),
    engineVersion: 'test',
  });
  const built = await service.build('development');
  const capsule = join(built.outputDirectory, 'game/player-package.json');
  const request = join(output, 'request.json');
  writeFileSync(request, JSON.stringify({ ticks: 1 }));
  const observed = join(output, 'player-observed.json');
  const player = (args: string[]) => {
    const r = spawnSync(resolve('target/debug/ai-game-player.exe'), args, {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 45000,
      maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r;
  };
  player([
    '--package',
    capsule,
    '--observe-runtime',
    observed,
    '--request',
    request,
  ]);
  const native = JSON.parse(readFileSync(observed, 'utf8'));
  assert.deepEqual(native.checkpoint, saved);
  assert.deepEqual(native.renderSnapshot.payload, moved.payload);
  const snapshot = join(output, 'snapshot.json'),
    png = join(output, 'player-gpu.png');
  writeFileSync(snapshot, JSON.stringify(native.renderSnapshot));
  player([
    '--render-snapshot',
    snapshot,
    '--asset-root',
    join(built.outputDirectory, 'game'),
    '--output',
    png,
    '--width',
    '960',
    '--height',
    '640',
  ]);
  const frameMatrix = moved.payload.drawables[0]!.transform2d!.matrix!;
  const geometry = affineShapeGeometry(
    frameMatrix,
    [2, 2],
    640 / 18,
    [0, 0],
    960,
    640,
  );
  assert(insideAffineShape(geometry.corners, geometry.x, geometry.y));
  assert(
    !insideAffineShape(geometry.corners, geometry.left + 1, geometry.top + 1),
  );
  const entry = `import React from 'react';import{createRoot}from'react-dom/client';import{EngineViewport}from ${JSON.stringify(join(repo, 'studio/electron/renderer/EngineViewport.tsx'))};window.aiGameStudio={workspace:{onExternalChange:()=>()=>{}}};const frames=${JSON.stringify([before, moved, hidden])};for(const frame of frames)for(const drawable of frame.payload.drawables)drawable.inputAction='fixture:shape';window.inputs=[];const root=createRoot(document.getElementById('root'));window.showIndex=i=>root.render(<EngineViewport snapshot={frames[i]} mode="game" showGrid={false} onInput={value=>window.inputs.push(value)}/>);window.showIndex(0);`;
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
    `<html><head><style>${readFileSync('studio/electron/renderer/styles.css', 'utf8')}html,body,#root{margin:0;width:100%;height:100%;overflow:hidden}</style></head><body><div id="root"></div><script src="app.js"></script></body></html>`,
  );
  const runner = join(output, 'runner.cjs');
  writeFileSync(
    runner,
    `const{app,BrowserWindow}=require('electron');const fs=require('node:fs');const assert=require('node:assert/strict');app.commandLine.appendSwitch('force-device-scale-factor','1');app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});const delay=ms=>new Promise(r=>setTimeout(r,ms));app.whenReady().then(async()=>{const win=new BrowserWindow({width:960,height:640,useContentSize:true,show:false,webPreferences:{backgroundThrottling:false}});await win.loadFile(${JSON.stringify(join(output, 'index.html'))});
 const inspect=async(center)=>win.webContents.executeJavaScript('('+${JSON.stringify(`function(cx){const c=document.querySelector('canvas[data-engine-viewport="game"]');if(!c)return null;const w=c.width,h=c.height,d=c.getContext('2d').getImageData(0,0,w,h).data;let red=0,bad=0,samples=0,sumX=0;const hx=2*Math.SQRT2*h/18,hy=Math.SQRT2*h/18;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=(y*w+x)*4,isRed=d[p]>250&&d[p+1]<5&&d[p+2]<5;if(isRed){red++;sumX+=x;}const dist=Math.abs(x+.5-cx)/hx+Math.abs(y+.5-h/2)/hy;if(Math.abs(dist-1)>.05){samples++;if(isRed!==(dist<1))bad++;}}return{red,center:red?sumX/red:null,bad,samples,w,h};}`)}+')('+center+')');
 const wait=async(cx,hidden=false)=>{const end=Date.now()+15000;while(Date.now()<end){const v=await inspect(cx);if(v&&(hidden?v.red===0:v.red>1000&&Math.abs(v.center-cx+.5)<1))return v;await delay(30);}throw Error('frame timeout');};
 const before=await wait(480+640/18);assert.equal(before.bad,0);await win.webContents.executeJavaScript('window.showIndex(1)');const moved=await wait(480+2*640/18);assert.equal(moved.bad,0);let capture;const captureDeadline=Date.now()+3000;while(Date.now()<captureDeadline){const image=await win.webContents.capturePage(),bitmap=image.toBitmap(),width=image.getSize().width;let red=0,sumX=0;for(let p=0;p<bitmap.length;p+=4)if(bitmap[p+2]>250&&bitmap[p+1]<5&&bitmap[p]<5){red++;sumX+=(p/4)%width;}if(red>1000&&Math.abs(sumX/red-moved.center)<1){capture=image;break;}await delay(20);}assert(capture,'composited screenshot must show moved frame');fs.writeFileSync(${JSON.stringify(join(output, 'studio.png'))},capture.toPNG());
 const click=async(x,y)=>{win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});const end=Date.now()+3000;while(Date.now()<end){const inputs=await win.webContents.executeJavaScript('window.inputs.splice(0)');if(inputs.length){assert.equal(inputs.length,1);return inputs[0].action;}await delay(20);}throw Error('pointer event timeout');};
 const hit=await click(551,320),outside=await click(452,271);assert.equal(hit,'fixture:shape');assert.equal(outside,'pointer:Mouse0');
 const gpu=await win.webContents.executeJavaScript('('+${JSON.stringify(`async function(url){const image=new Image();image.src=url;await image.decode();const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const d=ctx.getImageData(0,0,c.width,c.height).data;let bad=0,red=0;const cx=480+2*640/18,hx=2*Math.SQRT2*640/18,hy=Math.SQRT2*640/18;for(let y=0;y<640;y++)for(let x=0;x<960;x++){const p=(y*960+x)*4,r=d[p]>250&&d[p+1]<5&&d[p+2]<5;if(r)red++;const dist=Math.abs(x+.5-cx)/hx+Math.abs(y+.5-320)/hy;if(Math.abs(dist-1)>.05&&r!==(dist<1))bad++;}return{red,bad,clear:Array.from(d.slice(0,3))};}`)}+')('+JSON.stringify('data:image/png;base64,'+fs.readFileSync(${JSON.stringify(png)}).toString('base64'))+')');assert(gpu.red>1000);assert.equal(gpu.bad,0);assert.deepEqual(gpu.clear,[0,0,0]);
 await win.webContents.executeJavaScript('window.showIndex(2)');const hidden=await wait(0,true);const hiddenHit=await click(551,320);assert.equal(hiddenHit,'pointer:Mouse0');fs.writeFileSync(${JSON.stringify(join(output, 'pixels.json'))},JSON.stringify({before,moved,hidden:{red:hidden.red},gpu,pointer:{hit,outside,hiddenHit}},null,2));win.destroy();app.exit(0);}).catch(e=>{console.error(e);app.exit(1)});`,
  );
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
  const result = {
    fixtureRevision: 'native-affine-render/1',
    sourceHashes: Object.fromEntries(
      [
        'studio/presentation/native-render-projection.ts',
        'studio/electron/renderer/EngineViewport.tsx',
        'studio/electron/renderer/affine2d-shape.ts',
        'studio/presentation/affine2d-geometry.ts',
        'crates/player/src/native_player.rs',
        'crates/player/src/main.rs',
        'crates/player/src/player.wgsl',
        'scripts/check-r10-native-affine-render.ts',
        'docs/testing/R10-NATIVE-AFFINE-RENDER-v1.json',
      ].map((path) => [
        path,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ]),
    ),
    playerBinaryHash: createHash('sha256')
      .update(readFileSync(resolve('target/debug/ai-game-player.exe')))
      .digest('hex'),
    nativeBinaryHash: createHash('sha256')
      .update(readFileSync(resolve('target/debug/game-runtime.exe')))
      .digest('hex'),
    packageHash: createHash('sha256')
      .update(readFileSync(capsule))
      .digest('hex'),
    result: 'passed',
    checks: [
      'ordinary v5 render session',
      'incremental cache',
      'effective hidden shape',
      'disabled subtree removed from drawing',
      'ordinary Player build',
      'identical Studio/Player checkpoint and payload',
      'actual Canvas diamond pixels',
      'actual Player GPU diamond pixels',
      'precise affine hit geometry',
      'actual Electron pointer hit, exterior rejection and hidden rejection',
    ],
    pixels: JSON.parse(readFileSync(join(output, 'pixels.json'), 'utf8')),
    output,
    qualification: 'NOT_RUN',
    cameraBasis: 'identity basis fixture; affine cameras tested separately',
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({ result: result.result, output, pixels: result.pixels }),
  );
} finally {
  await runtime.close();
}
