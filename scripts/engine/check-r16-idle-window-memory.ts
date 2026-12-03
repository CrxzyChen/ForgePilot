import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';

// Attribution only: neither arm creates a game session. The lifecycle gate and
// its first-closed-cycle 32 MiB assertion are deliberately not changed.
const receiptPath = process.argv[2];
assert(receiptPath, 'Pass the current completed combined lifecycle receipt');
const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
assert.equal(receipt.cases[0].status, 'PASS');
assert.deepEqual(receipt.changedInputs, []);
for (const [path, hash] of Object.entries({
  ...receipt.hashes,
  ...receipt.artifactHashes,
}))
  assert.equal(hashFile(path), hash, path);
const prior = dirname(receipt.cases[0].details.receipt);
const build = join(prior, 'app/dist/electron');
mkdirSync('artifacts/engine-functional/r16-idle-window-memory', {
  recursive: true,
});
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r16-idle-window-memory/run-'),
);
const electron = createRequire(import.meta.url)('electron') as string;
const files: string[] = [];
const inputs = [
  receiptPath,
  ...Object.keys(receipt.hashes),
  ...Object.keys(receipt.artifactHashes),
  process.argv[1]!,
  'scripts/engine/owned-process-tree.py',
  electron,
];
const modes =
  process.argv[3] === '--cdp-only' ? ['cdp'] : ['no-capture', 'capture'];
const cases = modes.map((mode) => {
  const capture = mode !== 'no-capture';
  const cdp = mode === 'cdp';
  return {
    id: cdp
      ? 'idle-DPI-with120-CDP-captures'
      : capture
        ? 'idle-DPI-with120-captures'
        : 'idle-DPI-without-captures',
    async run() {
      const out = join(output, mode);
      const appRoot = join(out, 'app'),
        root = join(out, 'project');
      mkdirSync(join(appRoot, 'dist'), { recursive: true });
      cpSync(join(prior, 'project'), root, { recursive: true });
      for (const name of [
        'target',
        'templates',
        'schemas',
        'third-party',
        'assets',
      ])
        symlinkSync(resolve(name), join(appRoot, name), 'junction');
      symlinkSync(build, join(appRoot, 'dist/electron'), 'junction');
      const entry = join(out, 'probe.mjs');
      writeFileSync(
        entry,
        `
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {app,nativeImage} from 'electron';
const out=${JSON.stringify(out)},appRoot=${JSON.stringify(appRoot)},root=${JSON.stringify(root)},capture=${capture},cdp=${cdp};
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win,started=false,birth;const samples=[],errors=[];
const write=(name,v)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(v,null,2));
const js=code=>win.webContents.executeJavaScript(code);
const frame=()=>js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
const wait=async code=>{for(let i=0;i<400;i++){if(await js(code))return;await new Promise(r=>setTimeout(r,25));}throw Error('Timeout '+code);};
const tree=async()=>{const r=await promisify(execFile)('python',[${JSON.stringify(resolve('scripts/engine/owned-process-tree.py'))},String(process.pid),...(birth?[birth]:[])],{windowsHide:true,encoding:'utf8',timeout:15000});const t=JSON.parse(r.stdout);assert.equal(t.status,'MEASURED');birth??=t.rootBirth;assert.equal(t.rootBirth,birth);assert(!t.processes.some(p=>/^(?:game-runtime|ui-runtime-v2)[.]exe$/i.test(p.name)));return t;};
const sample=async(label,cycle)=>{assert.equal(await js("!!document.querySelector('[data-game-ui]')"),false);const t=await tree();const v={label,cycle,at:performance.now(),tree:t,main:process.memoryUsage(),metrics:app.getAppMetrics(),renderer:await js('({heap:performance.memory?{used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize}:null,dpi:devicePixelRatio,width:innerWidth,height:innerHeight})')};samples.push(v);write('samples',samples);return v;};
const scale=async d=>{win.webContents.setZoomFactor(d);win.setContentSize(Math.round(2000*d),Math.round(1600*d));await wait('devicePixelRatio==='+d);await frame();};
async function run(){if(started)return;started=true;let failure;try{await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");if(cdp&&!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');await sample('initial',-1);
for(let cycle=0;cycle<12;cycle++){let dpi=[1,1.5,2][cycle%3];await scale(dpi);let bytes=0;for(let f=0;f<120;f++){if(f===60){dpi=[1,1.5,2][(cycle+1)%3];await scale(dpi);}await frame();if(capture){const png=cdp?Buffer.from((await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:{x:0,y:0,width:Math.round(200*dpi),height:Math.round(24*dpi),scale:1}})).data,'base64'):(await win.webContents.capturePage({x:0,y:0,width:Math.round(200*dpi),height:Math.round(24*dpi)})).toPNG();assert.equal(png.readUInt32BE(16),Math.round(200*dpi));if(cdp&&cycle<3&&f===0){const other=(await win.webContents.capturePage({x:0,y:0,width:Math.round(200*dpi),height:Math.round(24*dpi)})).toPNG();assert.deepEqual(nativeImage.createFromBuffer(png).toBitmap(),nativeImage.createFromBuffer(other).toBitmap());writeFileSync(out+'/pair-'+dpi+'-cdp.png',png);writeFileSync(out+'/pair-'+dpi+'-electron.png',other);}bytes+=png.length;}}const s=await sample('post-cycle',cycle);s.captureBytes=bytes;write('samples',samples);console.log(JSON.stringify({arm:cdp?'cdp':capture?'capture':'no-capture',cycle:cycle+1,rssMiB:s.tree.rssBytes/1048576}));}
assert.equal(samples.length,13);
}catch(e){failure=String(e.stack??e);}finally{write('result',{status:failure?'FAIL':'PASS',failure,samples:samples.length,errors,qualification:'NOT_RUN',scope:'Idle product shell attribution only; no game session, no warm-baseline substitution, no GC, no memory acceptance',versions:process.versions});win?.destroy();app.exit(failure?1:0);}}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.on('console-message',(_e,level,message)=>{if(level>=3)errors.push(message)});w.webContents.once('did-finish-load',()=>{w.showInactive();void run();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`,
      );
      files.push(entry);
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      for (const key of Object.keys(env))
        if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE'))
          delete env[key];
      const child = spawn(electron, [entry], {
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '',
        stderr = '';
      child.stdout.on('data', (b) => {
        stdout = (stdout + b).slice(-200000);
        process.stdout.write(b);
      });
      child.stderr.on('data', (b) => {
        stderr = (stderr + b).slice(-200000);
      });
      const timer = setTimeout(() => child.kill(), 300000);
      const exit = await new Promise<number | null>((yes, no) => {
        child.on('close', yes);
        child.on('error', no);
      }).finally(() => clearTimeout(timer));
      const processPath = join(out, 'process.json');
      writeFileSync(
        processPath,
        JSON.stringify({ exit, stdout, stderr }, null, 2),
      );
      files.push(
        ...[
          processPath,
          join(out, 'samples.json'),
          join(out, 'result.json'),
          ...[1, 1.5, 2].flatMap((d) =>
            ['cdp', 'electron'].map((k) =>
              join(out, 'pair-' + d + '-' + k + '.png'),
            ),
          ),
        ].filter(existsSync),
      );
      const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'));
      assert.equal(exit, 0, JSON.stringify(result));
      assert.equal(result.status, 'PASS');
      assert.equal(result.samples, 13);
      assert.deepEqual(result.errors, []);
      return {
        result: join(out, 'result.json'),
        measurements: join(out, 'samples.json'),
        qualification: 'NOT_RUN',
      };
    },
  };
});
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'idle-window-memory-attribution',
  'IDLE_SHELL_ATTRIBUTION_NOT_MEMORY_ACCEPTANCE',
  cases,
  inputs,
  () => files,
);
