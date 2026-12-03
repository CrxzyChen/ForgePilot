import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import electronPath from 'electron';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const repo = resolve('.');
const persistence = process.argv.includes('--persistence');
const unmount = process.argv.includes('--unmount');
const fullQueue = process.argv.includes('--full-queue');
assert(
  [persistence, unmount, fullQueue].filter(Boolean).length <= 1,
  'Use separate persistence, unmount and full-queue fixtures',
);
const evidence = resolve('artifacts/r10-native-render-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'electron-'));
const manager = new ProjectManager({
  templateRoot: join(repo, 'templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Native render fixture',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
cpSync(join(repo, 'fixtures/r10/native-render-2d'), project.root, {
  recursive: true,
});
if (persistence) {
  const manifestPath = join(project.root, 'scripts/runtime.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.persistence = 'native-persistence-mailbox/1';
  manifest.input_actions['input:load'] = 'number';
  writeFileSync(manifestPath, JSON.stringify(manifest));
  writeFileSync(
    join(project.root, 'input/actions.json'),
    JSON.stringify({
      schemaVersion: '1.0.0',
      actions: [
        { id: 'input:move', bindings: ['ArrowRight'] },
        { id: 'input:load', bindings: ['KeyL'] },
      ],
    }),
  );
  writeFileSync(
    join(project.root, 'scripts/movement.ts'),
    `export const movement={onFixedUpdate(ctx){
    if(ctx.tick===0)ctx.setState({save:ctx.requestSave('campaign')});
    if(ctx.tick===1){if(ctx.takePersistenceResult(ctx.getState().save)?.outcome.status!=='saved')throw Error('Missing saved outcome');ctx.setState({ready:true});}
    if(ctx.tick>1&&ctx.readInput('input:load')===1)ctx.requestLoad('campaign');
    ctx.writeField('fixture:actor','instance:transform','/position/x',ctx.readField('fixture:actor','instance:transform','/position/x')+(ctx.readInput('input:move')??0));
  }};`,
  );
}
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const sourcePaths = [
  'docs/testing/R10-NATIVE-ELECTRON-FULL-QUEUE-v1.json',
  'studio/workspace/studio-command-registry.ts',
  'studio/runtime-host/native-studio-input-audit.ts',
  'studio/runtime-host/native-studio-input-policy.ts',
  'docs/testing/R10-NATIVE-ELECTRON-UNMOUNT-v1.json',
  'studio/electron/renderer/EngineViewport.tsx',
  'studio/electron/renderer/use-game-keyboard-input.ts',
  'studio/workspace/runtime-control-service.ts',
  'scripts/check-r10-native-render-electron.ts',
  'docs/testing/R10-NATIVE-ELECTRON-FOCUS-RESTORE-v1.json',
  'target/debug/game-runtime.exe',
];
const hashes = Object.fromEntries(
  sourcePaths.map((path) => [path, hash(join(repo, path))]),
);
let savedHash: string | undefined;
const loadTraces: unknown[] = [];
const scenePath = join(project.root, 'scenes/main.game.json');
const scene = JSON.parse(readFileSync(scenePath, 'utf8')) as SceneDocument;
const hidden = structuredClone(
  scene.objects.find((o) => o.id === 'fixture:static')!,
);
hidden.id = 'fixture:hidden';
hidden.visible = false;
hidden.components.find((c) => c.type === 'render:shape2d')!.data.color =
  '#ff00ff';
hidden.components.find((c) => c.type === 'core:transform2d')!.data.position = {
  x: 4,
  y: 2,
};
scene.objects.push(hidden);
writeFileSync(scenePath, JSON.stringify(scene));
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: join(repo, 'target/debug/kernelctl.exe'),
  worldRuntimePath: join(repo, 'target/debug/game-runtime.exe'),
});
const inputs: unknown[] = [];
const rejectedInputs: Array<{ code?: string; details?: unknown }> = [];
const entry = `import React,{useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {EngineViewport} from ${JSON.stringify(join(repo, 'studio/electron/renderer/EngineViewport.tsx'))};
// Fixture has no external resources; only the watcher subscription is inert.
window.aiGameStudio={workspace:{onExternalChange:()=>()=>{}}};
function App(){const [frame,setFrame]=useState(null);const [mounted,setMounted]=useState(true);window.setViewportMounted=setMounted;function accept(f){window.lastTick=f.tick;setFrame(f)}window.acceptFrame=accept;
useEffect(()=>{fetch('/frame').then(r=>r.json()).then(accept).catch(e=>window.failure=String(e))},[]);
return frame && mounted ? <EngineViewport snapshot={frame} mode="game" showGrid={false} onInput={input=>fetch('/input',{method:'POST',body:JSON.stringify(input)}).then(async r=>{if(${fullQueue}&&r.status===409){window.inputRejection=await r.json();return}if(!r.ok)throw new Error(await r.text());accept(await r.json())}).catch(e=>window.failure=String(e))}/> : null}
createRoot(document.getElementById('root')).render(<App/>);`;
const bundle = await build({
  stdin: { contents: entry, loader: 'tsx', resolveDir: repo },
  bundle: true,
  write: false,
  outfile: join(output, 'app.js'),
  platform: 'browser',
  format: 'iife',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const css = readFileSync(
  join(repo, 'studio/electron/renderer/styles.css'),
  'utf8',
);
const scriptOutput = bundle.outputFiles.find((file) =>
  file.path.endsWith('.js'),
);
assert(scriptOutput, 'Missing renderer JavaScript bundle');
const componentCss = bundle.outputFiles
  .filter((file) => file.path.endsWith('.css'))
  .map((file) => file.text)
  .join('\n');
const server = createServer(async (request, response) => {
  try {
    if (request.url === '/app.js') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(scriptOutput.text);
      return;
    }
    if (request.url === '/styles.css') {
      response.setHeader('Content-Type', 'text/css');
      response.end(
        css +
          componentCss +
          '\nhtml,body,#root{margin:0;width:100%;height:100%;overflow:hidden}',
      );
      return;
    }
    if (request.url === '/input') {
      assert.equal(request.method, 'POST');
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        assert(body.length < 4096);
      }
      const raw = JSON.parse(body) as {
        action: string;
        value: number;
        source: string;
      };
      const binding = raw.action.split(':').at(-1)!;
      const action = registry
        .snapshot()
        .inputActions?.find((a) => a.bindings.includes(binding))?.id;
      assert(action, `Missing fixture binding ${binding}`);
      inputs.push(raw);
      try {
        registry.queueRuntimeInput({ ...raw, action });
      } catch (error) {
        const rejected = error as { code?: string; details?: unknown };
        if (!fullQueue || rejected.code !== 'NATIVE_INPUT_QUEUE_LIMIT')
          throw error;
        const receipt = { code: rejected.code, details: rejected.details };
        rejectedInputs.push(receipt);
        response.statusCode = 409;
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify(receipt));
        return;
      }
      await registry.executeAsync('runtime.step_tick', {});
    }
    if (request.url === '/fill') {
      assert(fullQueue);
      assert.equal(request.method, 'POST');
      for (let i = 0; i < 256; i++)
        registry.queueRuntimeInput({
          action: 'input:move',
          value: 1,
          source: 'automation',
        });
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(registry.snapshot().runtime));
      return;
    }
    if (request.url === '/load' || request.url === '/step') {
      assert(persistence || (fullQueue && request.url === '/step'));
      assert.equal(request.method, 'POST');
      if (request.url === '/load')
        registry.queueRuntimeInput({
          action: 'input:load',
          value: 1,
          source: 'automation',
        });
      await registry.executeAsync('runtime.step_tick', {});
      loadTraces.push(
        (await registry.executeAsync('runtime.read_trace', {})).data,
      );
    }
    if (['/frame', '/input', '/load', '/step'].includes(request.url ?? '')) {
      const frame = registry.snapshot().runtime.renderSnapshot;
      assert(frame, JSON.stringify(registry.snapshot().runtime));
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(frame));
      return;
    }
    response.setHeader('Content-Type', 'text/html');
    response.end(
      '<!doctype html><link rel="stylesheet" href="/styles.css"><button id="focus-target" style="position:absolute;z-index:10">Focus target</button><div id="root"></div><script src="/app.js"></script>',
    );
  } catch (error) {
    response.statusCode = 500;
    response.end(String(error));
  }
});
try {
  await registry.executeAsync('runtime.start', {
    continuous: false,
    scene: 'scenes/main.game.json',
  });
  if (persistence)
    savedHash = hash(
      join(project.root, '.aigame/local/player-saves/campaign.json'),
    );
  await new Promise<void>((yes) => server.listen(0, '127.0.0.1', yes));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const runner = join(output, 'runner.cjs');
  writeFileSync(
    runner,
    `
const {app,BrowserWindow}=require('electron');const fs=require('node:fs');const assert=require('node:assert/strict');
app.commandLine.appendSwitch('force-device-scale-factor','1');
app.setPath('userData',${JSON.stringify(join(output, 'user-data'))});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1280,height:720,useContentSize:true,show:false,webPreferences:{backgroundThrottling:false}});
 win.webContents.on('console-message',(_event,...args)=>console.log(...args));
 await win.loadURL('http://127.0.0.1:${address.port}');
 const pixels=()=>win.webContents.executeJavaScript(\`(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));if(window.failure)throw new Error(window.failure);const c=document.querySelector('canvas[data-engine-viewport="game"]');if(!c)return null;const {width:w,height:h}=c;const d=c.getContext('2d').getImageData(0,0,w,h).data;function bounds(rgb){let x0=w,y0=h,x1=-1,y1=-1,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(rgb.every((v,j)=>Math.abs(d[i+j]-v)<2)&&d[i+3]===255){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);count++}}return {x0,y0,x1,y1,count}}return {tick:window.lastTick,width:w,height:h,actor:bounds([231,184,93]),static:bounds([73,205,221]),hidden:bounds([255,0,255])}})()\`);
 const wait=async test=>{const end=Date.now()+15000;while(Date.now()<end){const value=await pixels();if(value&&test(value))return value;await delay(30)}throw new Error('Frame timeout '+JSON.stringify(await pixels()))};
 const before=await wait(v=>v.actor.count>100&&v.static.count>100);
 assert.equal(before.hidden.count,0);
 assert.equal(before.width,1280);assert.equal(before.height,720);
 assert(Math.abs((before.actor.x0+before.actor.x1)/2-640)<=1);
 assert(Math.abs((before.actor.y0+before.actor.y1)/2-360)<=1);
 fs.writeFileSync(${JSON.stringify(join(output, 'before.png'))},(await win.webContents.capturePage()).toPNG());
 win.webContents.focus();
 await win.webContents.executeJavaScript(${JSON.stringify('document.querySelector("canvas[data-engine-viewport]").focus()')});
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
 const after=await wait(v=>v.tick===before.tick+1&&v.actor.x0===before.actor.x0+40);
 assert.equal(after.hidden.count,0);assert.deepEqual(after.static,before.static);assert.equal(after.actor.y0,before.actor.y0);assert.equal(after.actor.count,before.actor.count);
 fs.writeFileSync(${JSON.stringify(join(output, 'after.png'))},(await win.webContents.capturePage()).toPNG());
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});
 const released=await wait(v=>v.tick===after.tick+1);assert.deepEqual(released.actor,after.actor);
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
 const held=await wait(v=>v.tick===released.tick+1&&v.actor.x0===released.actor.x0+40);assert.equal(held.actor.x0,released.actor.x0+40);
 await win.webContents.executeJavaScript('document.getElementById("focus-target").focus()');
 assert.deepEqual(await win.webContents.executeJavaScript('({active:document.activeElement.id,focused:document.hasFocus()})'),{active:'focus-target',focused:true});
 const blurred=await wait(v=>v.tick===held.tick+1);assert.deepEqual(blurred.actor,held.actor);
 // A late key-up after refocusing the canvas must not emit a duplicate release.
 await win.webContents.executeJavaScript('document.querySelector("canvas[data-engine-viewport]").focus()');
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});
 await delay(100);
 assert.equal((await pixels()).tick,blurred.tick);
 let restore;
 if(${persistence}) {
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
   const holding=await wait(v=>v.tick===blurred.tick+1&&v.actor.x0===blurred.actor.x0+40);assert.equal(holding.actor.x0,blurred.actor.x0+40);
   const command=path=>win.webContents.executeJavaScript('fetch('+JSON.stringify(path)+',{method:"POST"}).then(async r=>{if(!r.ok)throw Error(await r.text());window.acceptFrame(await r.json())})');
   await command('/load');
   const loaded=await wait(v=>v.tick===1&&v.actor.x0===before.actor.x0);assert.deepEqual(loaded.actor,before.actor);
   await command('/step');
   const resumed=await wait(v=>v.tick===2&&v.actor.x0===before.actor.x0+40);assert.equal(resumed.actor.x0,before.actor.x0+40);
   win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});
   const stopped=await wait(v=>v.tick===3);assert.deepEqual(stopped.actor,resumed.actor);
   restore={holding,loaded,resumed,stopped};
   fs.writeFileSync(${JSON.stringify(join(output, 'restored.png'))},(await win.webContents.capturePage()).toPNG());
 }
 let unmountLifecycle;
 if(${unmount}) {
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
   const holding=await wait(v=>v.tick===blurred.tick+1&&v.actor.x0===blurred.actor.x0+40);
   await win.webContents.executeJavaScript('window.setViewportMounted(false)');
   const deadline=Date.now()+15000;let removed;
   while(Date.now()<deadline){removed=await win.webContents.executeJavaScript('({tick:window.lastTick,canvas:!!document.querySelector("canvas[data-engine-viewport]"),failure:window.failure})');if(removed.failure)throw Error(removed.failure);if(!removed.canvas&&removed.tick===holding.tick+1)break;await delay(30)}
   assert.equal(removed.canvas,false);assert.equal(removed.tick,holding.tick+1);
   await win.webContents.executeJavaScript('window.setViewportMounted(true)');
   const remounted=await wait(v=>v.tick===holding.tick+1);assert.deepEqual(remounted.actor,holding.actor);
   await win.webContents.executeJavaScript('document.querySelector("canvas[data-engine-viewport]").focus()');
   win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await delay(100);
   assert.equal((await pixels()).tick,remounted.tick);
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
   const pressedAgain=await wait(v=>v.tick===remounted.tick+1&&v.actor.x0===remounted.actor.x0+40);
   win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});
   const releasedAgain=await wait(v=>v.tick===pressedAgain.tick+1);assert.deepEqual(releasedAgain.actor,pressedAgain.actor);
   unmountLifecycle={holding,removed,remounted,pressedAgain,releasedAgain};
 }
 let fullQueueLifecycle;
 if(${fullQueue}) {
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
   const holding=await wait(v=>v.tick===blurred.tick+1&&v.actor.x0===blurred.actor.x0+40);
   const full=await win.webContents.executeJavaScript('fetch("/fill",{method:"POST"}).then(async r=>{if(!r.ok)throw Error(await r.text());return r.json()})');
   assert.equal(full.nativeInput.queued,256);assert.equal(full.tick,holding.tick);
   await win.webContents.executeJavaScript('document.getElementById("focus-target").focus()');
   const deadline=Date.now()+15000;let rejection;
   while(Date.now()<deadline){rejection=await win.webContents.executeJavaScript('window.inputRejection');if(rejection)break;await delay(30)}
   assert.equal(rejection?.code,'NATIVE_INPUT_QUEUE_LIMIT');assert.equal(rejection.details.releaseControl.status,'deferred');
   assert.equal((await pixels()).tick,holding.tick);
   const step=()=>win.webContents.executeJavaScript('fetch("/step",{method:"POST"}).then(async r=>{if(!r.ok)throw Error(await r.text());window.acceptFrame(await r.json())})');
   await step();const drained=await wait(v=>v.tick===holding.tick+1);assert.equal(drained.actor.x0,holding.actor.x0+40);
   await step();const stopped=await wait(v=>v.tick===drained.tick+1);assert.deepEqual(stopped.actor,drained.actor);
   await step();const stationary=await wait(v=>v.tick===stopped.tick+1);assert.deepEqual(stationary.actor,stopped.actor);
   await win.webContents.executeJavaScript('document.querySelector("canvas[data-engine-viewport]").focus()');
   win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});await delay(100);assert.equal((await pixels()).tick,stationary.tick);
   win.webContents.sendInputEvent({type:'keyDown',keyCode:'Right'});
   const pressedAgain=await wait(v=>v.tick===stationary.tick+1&&v.actor.x0===stationary.actor.x0+40);
   win.webContents.sendInputEvent({type:'keyUp',keyCode:'Right'});
   const releasedAgain=await wait(v=>v.tick===pressedAgain.tick+1);assert.deepEqual(releasedAgain.actor,pressedAgain.actor);
   fullQueueLifecycle={holding,full,rejection,drained,stopped,stationary,pressedAgain,releasedAgain};
   fs.writeFileSync(${JSON.stringify(join(output, 'full-queue.png'))},(await win.webContents.capturePage()).toPNG());
 }
 fs.writeFileSync(${JSON.stringify(join(output, 'pixels.json'))},JSON.stringify({before,after,released,held,blurred,restore,unmountLifecycle,fullQueueLifecycle},null,2));
 win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
`,
  );
  const child = spawn(electronPath as unknown as string, [runner], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (c) => (log += c));
  child.stderr.on('data', (c) => (log += c));
  const code = await new Promise<number | null>((yes, no) => {
    const timer = setTimeout(() => {
      child.kill();
      no(new Error('Electron timeout'));
    }, 45000);
    child.once('error', (error) => {
      clearTimeout(timer);
      no(error);
    });
    child.once('close', (value) => {
      clearTimeout(timer);
      yes(value);
    });
  });
  writeFileSync(join(output, 'electron-output.txt'), log);
  assert.equal(code, 0, log);
  assert.deepEqual(inputs, [
    { action: 'keyboard:ArrowRight', value: 1, source: 'keyboard' },
    { action: 'keyboard:ArrowRight', value: 0, source: 'keyboard' },
    { action: 'keyboard:ArrowRight', value: 1, source: 'keyboard' },
    { action: 'keyboard:ArrowRight', value: 0, source: 'keyboard' },
    ...(persistence
      ? [
          { action: 'keyboard:ArrowRight', value: 1, source: 'keyboard' },
          { action: 'keyboard:ArrowRight', value: 0, source: 'keyboard' },
        ]
      : []),
    ...(unmount || fullQueue
      ? [1, 0, 1, 0].map((value) => ({
          action: 'keyboard:ArrowRight',
          value,
          source: 'keyboard',
        }))
      : []),
  ]);
  if (persistence) {
    assert.equal(
      hash(join(project.root, '.aigame/local/player-saves/campaign.json')),
      savedHash,
    );
    assert.equal(loadTraces.length, 2);
    const loaded = loadTraces[0] as {
      summary: { status: string; tick: number };
      persistence: {
        status: string;
        initial: { session: string };
        final: { session: string };
      };
      restoreInputs: {
        synchronized: Array<{ action: string; value: unknown }>;
      };
    };
    assert.equal(loaded.summary.status, 'paused');
    assert.equal(loaded.summary.tick, 1);
    assert.equal(loaded.persistence.status, 'replaced');
    assert.notEqual(
      loaded.persistence.initial.session,
      loaded.persistence.final.session,
    );
    assert.equal(
      loaded.restoreInputs.synchronized.find((i) => i.action === 'input:move')
        ?.value,
      1,
    );
  }
  assert(sourcePaths.every((path) => hash(join(repo, path)) === hashes[path]));
  assert.deepEqual(
    registry
      .snapshot()
      .runtime.renderSnapshot?.payload.drawables.find(
        (drawable) => drawable.objectId === 'fixture:actor',
      )?.transform2d?.position,
    persistence ? [1, 0] : fullQueue ? [5, 0] : unmount ? [4, 0] : [2, 0],
  );
  if (fullQueue) {
    assert.equal(rejectedInputs.length, 1);
    const summary = registry.snapshot().runtime;
    assert.equal(summary.nativeInput!.accepted, 264);
    assert.equal(summary.nativeInput!.applied, 264);
    assert.equal(summary.nativeInput!.rejected, 1);
    assert.equal(summary.nativeInput!.queuePeak, 256);
    assert.equal(summary.nativeReleaseControl!.pending, 0);
    assert.equal(summary.nativeReleaseControl!.deferred, 1);
    assert.equal(summary.nativeReleaseControl!.queued, 1);
  }
  writeFileSync(
    join(evidence, 'electron-result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        persistence,
        unmount,
        fullQueue,
        rejectedInputs,
        hashes,
        savedHash,
        loadTraces,
        scope:
          'Real EngineViewport + Chromium sendInputEvent + HTTP test adapter + Studio registry + native runtime; canvas focus transfer; selected optional persistence, unmount or full-queue release checks. Not OS SendInput, production Workbench IPC/error panel, slow-simulation latency or Player qualification.',
        output,
        inputs,
        pixels: JSON.parse(readFileSync(join(output, 'pixels.json'), 'utf8')),
        runtime: registry.snapshot().runtime,
      },
      null,
      2,
    ),
  );
  cpSync(join(evidence, 'electron-result.json'), join(output, 'result.json'));
  console.log(
    'PASS native Electron: focus, native movement and selected lifecycle checks',
    output,
  );
} finally {
  await registry.executeAsync('runtime.stop', {});
  registry.dispose();
  server.closeAllConnections();
  await new Promise<void>((yes) => server.close(() => yes()));
}
