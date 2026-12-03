import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeGameHostClient } from '../studio/runtime-host/adapters/native-game-host-client.ts';
import { runtimeProjectRevision } from '../studio/runtime-host/runtime-input-log.ts';
import { NativePreviewService } from '../studio/workspace/native-preview-service.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { extractPortablePackageZip } from '../studio/workspace/portable-package-archive.ts';
import { farX, regionState } from './region-companion-source.mjs';

const root = resolve(process.argv[2]);
const executable = resolve(process.argv[3]);
assert.equal(basename(root),'project');
const reopened = JSON.parse(fs.readFileSync(join(dirname(root),'editor-reopen.json')));
assert.equal(reopened.status,'PASS');
assert.equal(reopened.root,root);
assert.equal(fs.realpathSync(root),root);
const out = fs.mkdtempSync(join(dirname(root),'delivery-'));
const font = resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const write = (name,value) => fs.writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n');
const result = { platform:process.platform, executable:sha(executable), revision:runtimeProjectRevision(root), hosts:{} };
console.log(out);
const pulse = (atMs,action) => [{atMs,action,value:1},{atMs:atMs+300,action,value:0}];
const tape = restored => ({version:'native-input-replay/1',events: (restored ? [
  [4000,'input:load'],[12000,'input:proof'],[15000,'input:wave-toggle'],[22000,'input:proof'],[25500,'input:proof'],
] : [
  [3000,'input:proof'],[5500,'input:wave-toggle'],[12000,'input:save'],[15500,'input:proof'],
]).flatMap(([time,action]) => pulse(time,action))});

async function travel(host, restored, bundle, program) {
  const start=performance.now();
  const output = join(out,host+'-'+(restored?'restored':'first'));
  fs.mkdirSync(output);
  const saves = host==='studio'?join(root,'.aigame/local/native-preview-saves'):join(out,'player-saves');
  const old = process.env.AIGAME_NATIVE_INPUT_REPLAY;
  process.env.AIGAME_NATIVE_INPUT_REPLAY = JSON.stringify(tape(restored));
  let service, child, client, closed, stderr='';
  const states = [];
  const savesAtMs = [];
  const files = (restored?['proof','proof','proof']:['proof','campaign','proof']).map(name=>join(saves,name+'.json'));
  const previous = new Map(files.map(file=>[file,fs.existsSync(file)?sha(file):null]));
  try {
    let state;
    if (host==='studio') {
      service = new NativePreviewService({projectRoot:root,executable,uiFontPath:font,
        observation:{version:'native-game-host-observation/1',frames:32768,directory:output}});
      assert.equal((await service.execute('player.preview.start',{})).status,'running');
      state = async () => {
        const r=await service.execute('player.preview.status',{});
        assert(!r.error&&!r.processRetired&&r.status==='running',JSON.stringify(r));
      };
    } else {
      const owner='preview:region-companion';
      child = spawn(program,['--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saves,
        '--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(output,'player.json')})],
        {cwd:bundle,windowsHide:true,stdio:['pipe','pipe','pipe']});
      child.stderr.on('data',d=>stderr=(stderr+d).slice(-100000));
      closed=new Promise((ok,no)=>{child.once('error',no);child.once('close',(code,signal)=>ok({code,signal}));});
      client = new NativeGameHostClient(child,owner);
      await client.ready;
      state = async () => {const r=await client.request('read-state');assert(!r.state.failed,JSON.stringify(r.state));};
    }
    for (const [i,file] of files.entries()) {
      const end=Date.now()+65000;
      while (!fs.existsSync(file)||sha(file)===previous.get(file)) {
        await state();
        if (Date.now()>end) throw Error('missing new '+file);
        await delay(100);
      }
      previous.set(file,sha(file));
      const stored=join(out,host+'-'+(restored?'resume':'trip')+'-'+i+'-'+basename(file));
      fs.copyFileSync(file,stored);
      states.push(regionState(stored));
      savesAtMs.push(performance.now()-start);
    }
    if(service) {
      const ended=await service.execute('player.preview.stop',{});
      assert(ended.processRetired&&!ended.forced);
    } else {
      await client.request('close');
      assert.deepEqual(await closed,{code:0,signal:null});
    }
    const reports=fs.readdirSync(output).filter(p=>p.endsWith('.json'));
    assert.equal(reports.length,1);
    const telemetry=JSON.parse(fs.readFileSync(join(output,reports[0])));
    assert.equal(telemetry.failure,null);assert(telemetry.framesPresented>0);
    assert(Object.values(telemetry.retirement).every(Boolean));
    return {states,frames:telemetry.framesPresented,elapsedMs:performance.now()-start,savesAtMs};
  } finally {
    if(old===undefined)delete process.env.AIGAME_NATIVE_INPUT_REPLAY;else process.env.AIGAME_NATIVE_INPUT_REPLAY=old;
    await service?.dispose();client?.detach();
    if(child&&!child.killed&&child.exitCode===null){child.kill();await closed;}
    fs.writeFileSync(join(output,'stderr.log'),stderr);
  }
}

async function runHost(host,bundle,program) {
  const first=await travel(host,false,bundle,program),resume=await travel(host,true,bundle,program);
  const [a,b,bLater]=first.states,[bRestored,aReturned,aLater]=resume.states;
  const identity=s=>s.roles.map(({id,origin,generation,parent})=>({id,origin,generation,parent}));
  assert.equal(a.roles.length,2);
  for(const s of [...first.states,...resume.states]) {
    assert.deepEqual(identity(s),identity(a));
    assert(s.roles.every(r=>r.initializations===1&&r.steps>0));
    assert.equal(s.births,1);
    assert.equal(s.companionMesh,'mesh:complete-character-budget');
    assert.equal(s.cameraX,s.focusX);
  }
  for (const s of [a,aReturned,aLater]) {assert.equal(s.focusX,0);assert.equal(s.companionX,0);}
  for (const s of [b,bLater,bRestored]) {assert.equal(s.focusX,farX);assert.equal(s.companionX,farX);}
  assert.equal(a.trips,0);assert.equal(a.east,0);assert(a.west>0);
  assert.equal(b.trips,1);assert.deepEqual(b.visited,Array.from({length:21},(_,i)=>i*1000));
  assert.equal(aReturned.trips,2);assert.deepEqual(aReturned.visited,[...b.visited,...b.visited.slice(0,-1).reverse()]);
  assert.equal(bLater.west,b.west);assert(bLater.east>b.east);
  assert.equal(bRestored.west,b.west);assert(bRestored.east>b.east);
  assert.equal(aReturned.east,aLater.east);assert(aLater.west>aReturned.west);
  for (const [i,role] of a.roles.entries()) {
    assert(b.roles[i].steps>role.steps);assert(bLater.roles[i].steps>b.roles[i].steps);
    assert(bRestored.roles[i].steps>b.roles[i].steps);assert(bRestored.roles[i].restores>b.roles[i].restores);
    assert(aLater.roles[i].steps>aReturned.roles[i].steps);
  }
  result.hosts[host]={first,resume};
  write('progress.json',result);
}

try {
  const builder=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:executable,uiFontPath:font,engineVersion:'0.4.0-preview.1'});
  const buildStarted=performance.now();
  const report=await builder.build('release');
  result.buildMs=performance.now()-buildStarted;
  const manifest=JSON.parse(fs.readFileSync(join(root,'scripts/runtime.json')));
  result.workload={cells:manifest.activity.cells.length,distancePerLeg:farX,sceneObjects:JSON.parse(fs.readFileSync(join(root,manifest.scene))).objects.length,
    prefabRoles:manifest.behaviors.templates.length,sourceFilesReadByRevision:'original project-wide content scope',packageFiles:report.fileCount};
  assert.equal(report.projectRevision,result.revision);assert.equal(sha(report.zipPath),report.zipSha256);
  assert.deepEqual(builder.readReport('release'),report);write('build-report.json',report);
  const unpack=join(out,'unpacked');fs.mkdirSync(unpack);
  if (process.platform==='win32') {
    const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      'Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:REGION_ZIP,$env:REGION_DEST)'],
      {env:{...process.env,REGION_ZIP:report.zipPath,REGION_DEST:unpack},windowsHide:true,encoding:'utf8'});
    assert.equal(r.status,0,r.stderr);
  } else extractPortablePackageZip(fs.readFileSync(report.zipPath),report.packageName,unpack,report.executable);
  const packageRoot=join(unpack,report.packageName);
  for(const [path,digest] of Object.entries(report.files))assert.equal(sha(join(packageRoot,path)),digest,path);
  await runHost('studio');
  // Temporarily hide this owned test project while both extracted Player processes run.
  const offline=join(dirname(root),basename(root)+'-offline');
  assert(!fs.existsSync(offline));
  fs.renameSync(root,offline);
  try { await runHost('independent',packageRoot,join(packageRoot,report.executable)); }
  finally {fs.renameSync(offline,root);}
  assert.equal(runtimeProjectRevision(root),result.revision);
  result.status='PASS';
} catch(error) {
  result.status='FAIL';result.failure=error.stack;
  throw error;
} finally {
  write('result.json',result);
}
