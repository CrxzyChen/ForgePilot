import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { ownedProcessObserverSource } from './owned-process-observer-source.ts';
import { perRecordObserverSource, reconstructLifecycleRecords } from './lifecycle-record-writes.ts';

const contract = 'docs/testing/R16-IDLE-SHELL-DPI-CONTROL.json';
const spec = JSON.parse(readFileSync(contract, 'utf8'));
const source = JSON.parse(readFileSync(spec.sourceGate, 'utf8'));
assert.equal(source.cases[0].status, 'PASS'); assert.equal(source.status, 'FAIL');
assert.deepEqual(source.changedInputs, []); assert.deepEqual(source.skips, []);
for (const [p, h] of Object.entries({ ...source.hashes, ...source.artifactHashes })) assert.equal(hashFile(p), h, p);
const prior = dirname(source.cases[0].details.receipt), appRoot = join(prior, 'app');
const cyclesPath = join(prior, 'cycles.json'), originalCycles = JSON.parse(readFileSync(cyclesPath, 'utf8'));
assert.equal(originalCycles.length, 30);
const base = resolve('artifacts/engine-functional/r16-idle-shell-dpi-control'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')), root = join(out, 'project');
cpSync(join(prior, 'project'), root, { recursive: true });
const schedule = originalCycles.map((c: { cycle: number; totalMs: number; frames: Array<{ frame: number; completedAt: number; dpi: number }> }) => ({
  cycle: c.cycle, minimumRoundMs: c.totalMs,
  frames: c.frames.map(f => ({ frame: f.frame, dpi: f.dpi, minimumOffsetMs: f.completedAt - c.frames[0]!.completedAt })),
}));
const schedulePath = join(out, 'schedule.json'); writeFileSync(schedulePath, JSON.stringify(schedule, null, 2));
const probe = join(out, 'probe.mjs');
writeFileSync(probe, `
import assert from 'node:assert/strict';import {writeFileSync,readFileSync} from 'node:fs';import {pathToFileURL} from 'node:url';import {app} from 'electron';import {createHash} from 'node:crypto';import {execFile} from 'node:child_process';
const out=${JSON.stringify(out)},root=${JSON.stringify(root)},appRoot=${JSON.stringify(appRoot)};
const schedule=JSON.parse(readFileSync(${JSON.stringify(schedulePath)},'utf8'));
process.env.AIGAME_STUDIO_ROOT=appRoot;process.env.AIGAME_STUDIO_USER_DATA=out+'/user-data';process.env.AIGAME_STUDIO_UI2_GATE_PROJECT=root;delete process.env.AIGAME_STUDIO_OPEN_PROJECT;
app.commandLine.appendSwitch('force-device-scale-factor','1');
let win,started=false;const cycles=[],consoleErrors=[];
const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));
const js=code=>win.webContents.executeJavaScript(code);
const wait=async(code)=>{for(let i=0;i<400;i++){if(await js(code))return;await new Promise(r=>setTimeout(r,25));}throw Error('Timed out '+code);};
const delayUntil=async deadline=>{while(performance.now()<deadline)await new Promise(r=>setTimeout(r,Math.max(1,deadline-performance.now())));};
async function run(){if(started)return;started=true;let failure;try{
 await wait("!!document.querySelector('.ide-shell-v2 .titlebar-run button[title=运行游戏]')");
 await js("window.lifecycleRuntime=null;window.lifecycleCallbacks=0;window.lifecycleUnsubscribe=window.aiGameStudio.workspace.onRuntimeState(s=>{window.lifecycleCallbacks++;window.lifecycleRuntime={tick:s.tick,status:s.status,sessionId:s.sessionId,generation:s.generation}});void 0");
 ${perRecordObserverSource(ownedProcessObserverSource(resolve('scripts/engine/owned-process-tree.py')))}
 const initial=await tree('initial');write('initial-process-tree',initial);
 if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3');
 const scale=async d=>{win.webContents.setZoomFactor(d);win.setContentSize(Math.round(2000*d),Math.round(1600*d));await wait('devicePixelRatio==='+d);await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');};
 for(let cycle=0;cycle<30;cycle++){
  const original=schedule[cycle];assert.equal(original.cycle,cycle);const dpi=[1,1.5,2][cycle%3];await scale(dpi);
  const startedAt=performance.now(),frames=[],bounds=[{frame:0,dpi,contentBounds:win.getContentBounds()}];
  const idle=()=>js("({gameUI:!!document.querySelector('[data-game-ui]'),workbench:!!document.querySelector('.ide-shell-v2'),runtime:window.lifecycleRuntime,callbacks:window.lifecycleCallbacks,dpi:devicePixelRatio})");
  const before=await idle();assert(before.workbench&&!before.gameUI);assert(!before.runtime||before.runtime.status!=='running');
  for(let frame=0;frame<120;frame++){
   const plan=original.frames[frame];assert.equal(plan.frame,frame);
   if(frame===60){await scale(plan.dpi);bounds.push({frame,dpi:plan.dpi,contentBounds:win.getContentBounds()});}
   await delayUntil(startedAt+plan.minimumOffsetMs);
   const captureStarted=performance.now();
   const image=Buffer.from((await win.webContents.debugger.sendCommand('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false,clip:{x:0,y:0,width:200*plan.dpi,height:24*plan.dpi,scale:1}})).data,'base64');
   const completedAt=performance.now();assert.equal(image.readUInt32BE(16),200*plan.dpi);assert.equal(image.readUInt32BE(20),24*plan.dpi);
   frames.push({frame,dpi:plan.dpi,deadline:startedAt+plan.minimumOffsetMs,captureStarted,completedAt,sha256:createHash('sha256').update(image).digest('hex'),physical:[image.readUInt32BE(16),image.readUInt32BE(20)]});
   if(frame===119)writeFileSync(out+'/cycle-'+cycle+'-shell.png',image);
  }
  await delayUntil(startedAt+original.minimumRoundMs);
  const beforeEndTree=await tree('before-end-'+cycle),after=await idle(),beforeEnd=app.getAppMetrics();
  assert(after.workbench&&!after.gameUI);assert(!after.runtime||after.runtime.status!=='running');
  const afterEndTree=await tree('after-end-'+cycle),afterEnd=app.getAppMetrics(),mainMemory=process.memoryUsage();
  for(const t of [beforeEndTree,afterEndTree])assert(!t.processes.some(p=>/^(?:game-runtime|ui-runtime-v2|studio-host-clock)[.]exe$/i.test(p.name)));
  const row={cycle,dpi,bounds,startedAt,completedAt:performance.now(),sourceMinimumMs:original.minimumRoundMs,before,after,beforeEndTree,afterEndTree,beforeEnd,afterEnd,mainMemory,frames};cycles.push(row);write('cycle-'+cycle,row);
  console.log(JSON.stringify({phase:'idle-shell-dpi-control',cycle:cycle+1,total:30,captures:frames.length}));
 }
}catch(e){failure=String(e.stack??e);}finally{write('control-result',{status:failure?'FAIL':'PASS',failure,cycles:cycles.length,captures:cycles.reduce((n,c)=>n+c.frames.length,0),consoleErrors,versions:process.versions,qualification:'NOT_RUN',scope:'Idle shell diagnostic; no gameplay/UI/audio lifecycle equivalence and no memory qualification.'});win?.destroy();app.exit(failure?1:0);}}
app.on('browser-window-created',(_e,w)=>{win=w;w.webContents.on('console-message',(_event,level,message)=>{if(level>=2)consoleErrors.push({level,message});});w.webContents.once('did-finish-load',()=>{w.showInactive();void run();});});
await import(pathToFileURL(appRoot+'/dist/electron/main/main.js').href);
`);
const syntax = spawnSync(process.execPath, ['--check', probe], { encoding: 'utf8', windowsHide: true });
assert.equal(syntax.status, 0, syntax.stderr);
const electron = createRequire(import.meta.url)('electron') as string;
const allFiles = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
await runEngineGate('R16', spec.identity, 'idle-shell-dpi-control', 'IDLE_SHELL_CONTROL_NOT_GAME_ACCEPTANCE', [{
  id: 'same-current-build-thirty-idle-rounds-all-DPI-captures-and-process-observations', async run() {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    for (const key of Object.keys(env)) if (key.startsWith('AIGAME_STUDIO_') && key.includes('GATE')) delete env[key];
    const child = spawn(electron, [probe], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; process.stdout.write(d); }); child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => child.kill(), spec.timeoutMs);
    const exit = await new Promise<number | null>((yes, no) => { child.on('close', yes); child.on('error', no); }).finally(() => clearTimeout(timer));
    writeFileSync(join(out, 'process.json'), JSON.stringify({ exit, stdout, stderr, executable: electron, args: [probe] }, null, 2));
    const reconstructed = reconstructLifecycleRecords(out);
    writeFileSync(join(out, 'reconstruction.json'), JSON.stringify({ ...reconstructed, afterChildExit: true, exit }, null, 2));
    const result = JSON.parse(readFileSync(join(out, 'control-result.json'), 'utf8'));
    assert.equal(exit, 0, JSON.stringify(result)); assert.equal(result.status, 'PASS'); assert.equal(result.cycles, 30); assert.equal(result.captures, 3600);
    assert.equal(reconstructed.cycles, 30); assert.equal(reconstructed.observations, 61);
    assert.equal(result.consoleErrors.filter((e: { level: number }) => e.level >= 3).length, 0);
    return { output: out, sourceGate: spec.sourceGate, cycles: 30, captures: 3600, qualification: 'NOT_RUN' };
  },
}], [...new Set([process.argv[1]!, contract, spec.sourceGate, cyclesPath, ...Object.keys(source.hashes),
  ...allFiles(root).filter(p => !p.includes('.aigame\\local') && !p.includes('.aigame/local')),
  ...Object.keys(source.artifactHashes).filter(p => resolve(p).startsWith(resolve(appRoot) + '\\')), electron,
  'scripts/engine/owned-process-observer-source.ts', 'scripts/engine/lifecycle-record-writes.ts', 'scripts/engine/evidence.ts'])],
() => allFiles(out).filter(p => !p.includes('\\project\\')));
