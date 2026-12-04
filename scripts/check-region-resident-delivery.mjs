import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeGameHostClient } from '../studio/runtime-host/adapters/native-game-host-client.ts';
import { runtimeProjectRevision } from '../studio/runtime-host/runtime-input-log.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { evidence, inputTape, plans, portableEvidence, sha, verifyJourney, watchSlots, write } from './region-resident-journey.mjs';

const [operation, arg] = process.argv.slice(2);
assert(['prepare', 'prepare-historical', 'author', 'verify'].includes(operation), 'Expected prepare, prepare-historical, author <run>, or verify <run>');
const prepare = operation === 'prepare' || operation === 'prepare-historical';
const parent = operation === 'prepare-historical' ? evidence : portableEvidence;
if (prepare) fs.mkdirSync(parent,{recursive:true});
const run = prepare ? fs.mkdtempSync(join(parent,'run-')) : resolve(arg);
assert([portableEvidence,evidence].includes(dirname(run)));
const portable = dirname(run) === portableEvidence;
assert(basename(run).startsWith('run-'));
const root = join(run, 'project');
const binary = resolve('target/debug/ai-game-player.exe');
const electron = resolve('node_modules/electron/dist/electron.exe');
const bundleRoot = portable ? resolve('dist/electron') : fs.readFileSync(join(evidence, 'electron-path.txt'), 'utf8').replace(/^\uFEFF/, '').trim();
const main = join(bundleRoot, 'main/main.js');
const logger = path => fs.openSync(path, 'w');

async function workbench(phase, out, revision) {
  const env = { ...process.env, AIGAME_STUDIO_ROOT:resolve('.'), AIGAME_STUDIO_UI2_GATE_PROJECT:root,
    AIGAME_STUDIO_USER_DATA:join(run,'profile'), AIGAME_COMPUTE_SERVICE_DIRECTORY:join(run,'service'),
    REGION_PORTABLE:String(portable), REGION_MAIN:main, REGION_OUT:out, REGION_PHASE:phase, REGION_REVISION:revision ?? '' };
  delete env.ELECTRON_RUN_AS_NODE;
  if (phase !== 'author') {
    env.AIGAME_NATIVE_INPUT_REPLAY = JSON.stringify(inputTape(phase));
    env.AIGAME_NATIVE_PREVIEW_OBSERVATION = JSON.stringify({version:'native-game-host-observation/1',frames:32768,directory:join(out,'frames')});
  }
  const fd = logger(join(out, 'electron.log'));
  try {
    const child = spawn(electron, [resolve('scripts/region-resident-workbench.mjs')], { env, windowsHide:true,stdio:['ignore',fd,fd] });
    const code = await new Promise((ok,no) => { child.once('error',no); child.once('close',ok); });
    const result = JSON.parse(fs.readFileSync(join(out,'workbench.json')));
    assert.equal(code, 0, JSON.stringify(result)); assert.equal(result.status,'PASS');
    return result;
  } finally { fs.closeSync(fd); }
}

async function build() {
  const builder = new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:binary,
    uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'});
  const report = await builder.build('release');
  assert(report.ok,JSON.stringify(report)); assert.equal(report.projectRevision,runtimeProjectRevision(root));
  assert.deepEqual(builder.readReport('release'),report); assert.equal(sha(report.zipPath),report.zipSha256);
  const unpack = fs.mkdtempSync(join(run, 'unpacked-'));
  const r = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:REGION_ZIP,$env:REGION_DEST)'],
    { env:{...process.env,REGION_ZIP:report.zipPath,REGION_DEST:unpack},windowsHide:true,encoding:'utf8' });
  assert.equal(r.status,0,r.stderr);
  const bundle = join(unpack,report.packageName);
  for (const [path,id] of Object.entries(report.files)) assert.equal(sha(join(bundle,path)),id,path);
  const program = join(bundle, report.executable);
  assert.equal(sha(program),sha(binary));
  write(join(unpack,'build-report.json'),report);
  return { bundle, program, revision:report.projectRevision, zip:report.zipPath, zipSha256:report.zipSha256,
    fileCount:Object.keys(report.files).length, executable:sha(program) };
}

function reusePackage(previousBatch) {
  const previous = JSON.parse(fs.readFileSync(join(resolve(previousBatch),'result.json')));
  const pkg = previous.package;
  assert.equal(previous.project,root); assert.equal(pkg.revision,runtimeProjectRevision(root));
  assert.equal(pkg.executable,sha(binary)); assert.equal(pkg.executable,sha(pkg.program));
  assert.equal(sha(pkg.zip),pkg.zipSha256);
  const report = JSON.parse(fs.readFileSync(join(dirname(pkg.bundle),'build-report.json')));
  assert.equal(report.zipSha256,pkg.zipSha256);
  for (const [file, digest] of Object.entries(report.files)) assert.equal(sha(join(pkg.bundle,file)),digest,file);
  return pkg;
}

async function independent(phase, out, pkg, slotRoot) {
  const watcher = watchSlots(phase,slotRoot);
  const owner = 'preview:region-residency', fd = logger(join(out,'stderr.log'));
  const child = spawn(pkg.program,['--native-host-stdio','native-game-host/1','--native-host-owner',owner,
    '--save-root',slotRoot,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,
      report:join(out,'frames','player.json')})],{ cwd:pkg.bundle,env:{...process.env,AIGAME_NATIVE_INPUT_REPLAY:JSON.stringify(inputTape(phase))},
      windowsHide:true,stdio:['pipe','pipe',fd] });
  const closed = new Promise((ok,no) => {child.once('error',no);child.once('close',(code,signal) => ok({ code,signal }));});
  const client = new NativeGameHostClient(child,owner);
  try {
    await client.ready;
    await watcher(out, async () => {
      const r = await client.request('read-state');
      assert(!r.state.failed,JSON.stringify(r.state));
    });
    await delay(450);
    await client.request('close');
    assert.deepEqual(await closed, { code:0,signal:null });
    return { pid:child.pid };
  } finally {
    client.detach();
    if (child.exitCode === null && !child.killed) { child.kill(); await closed; }
    fs.closeSync(fd);
  }
}

async function verifyHost(host, pkg, batch) {
  const dir = join(batch, host);
  fs.mkdirSync(dir);
  const slotRoot = host === 'studio' ? join(root,'.aigame/local/native-preview-saves') : join(dir,'saves');
  const campaign = join(slotRoot,'campaign.json');
  const results = {};
  for (const phase of ['first','resume']) {
    const out = join(dir,phase); fs.mkdirSync(join(out,'frames'),{recursive:true});
    const before = phase === 'resume' ? sha(campaign) : null;
    const instance = host === 'studio' ? await workbench(phase,out,pkg.revision) : await independent(phase,out,pkg,slotRoot);
    if (phase === 'resume') assert.equal(sha(campaign),before,'loading rewrote original slot');
    const reports = fs.readdirSync(join(out,'frames')).filter(f => f.endsWith('.json'));
    assert.equal(reports.length,1);
    const path = join(out,'frames',reports[0]), raw=JSON.parse(fs.readFileSync(path));
    assert.equal(raw.failure,null); assert(raw.framesPresented>0 && !raw.observation.overflow);
    assert(Object.values(raw.retirement).every(Boolean)); assert.equal(raw.inputReplay.remaining,0);
    assert.equal(raw.inputReplay.receipts.length,plans[phase].events.length*2);
    assert(raw.inputReplay.receipts.every(r => r.accepted));
    assert.equal(raw.inputAudit.accepted,raw.inputAudit.applied); assert.equal(raw.inputAudit.rejected,0);
    if (host === 'studio') {
      assert.equal(instance.result.native.sha256,pkg.executable);
      if (portable) assert.equal(fs.realpathSync.native(instance.result.native.executable), fs.realpathSync.native(binary));
    }
    results[phase] = { owner:instance,pid:host === 'studio' ? instance.result.native.pid : instance.pid,
      frames:raw.framesPresented, evidence:path, reportSha256:sha(path),campaignSha256:sha(campaign) };
    write(join(out,'phase-result.json'),results[phase]);
  }
  assert.notEqual(results.first.pid,results.resume.pid,'distinct OS sessions');
  return { ...results, states:verifyJourney(dir,JSON.parse(fs.readFileSync(join(run,'source.json'))).actors) };
}

async function dispatch() {
  if (prepare) {
    let seed, actors, oldFailure;
    if (portable) {
      const {createRegionSeed,portableActors} = await import('./region-resident-fixture.mjs');
      seed = createRegionSeed(run);
      actors = portableActors;
    } else {
      const baseline = JSON.parse(fs.readFileSync(join(evidence,'baseline.json')));
      for (const [path,id] of Object.entries(baseline.identities).filter(([path]) => path.startsWith('artifacts/'))) {
        assert.equal(sha(path),id,'original evidence changed '+path);
      }
      seed = resolve(baseline.source);
      oldFailure = baseline.failedScenario;
    }
    fs.cpSync(seed,root,{recursive:true,filter:path => !['out','.aigame','.git','node_modules'].includes(basename(path))});
    fs.mkdirSync(join(run,'author'));
    write(join(run,'source.json'),{seed,root,originalRevision:runtimeProjectRevision(root),oldFailure,actors,portable});
  } else if (operation === 'author') {
    assert(!fs.existsSync(join(run,'author','applied.json')));
    await workbench('author',join(run,'author'));
  } else if (operation === 'verify') {
    const batch = fs.mkdtempSync(join(run,'delivery-'));
    const result = { batch, project:root, platform:process.platform, node:process.version,
      sources:{checkout:fs.realpathSync.native('.'),player:fs.realpathSync.native(binary),electron:fs.realpathSync.native(electron),
        seed:JSON.parse(fs.readFileSync(join(run,'source.json'))).seed, portable},
      executable:sha(binary), main:sha(main), mainPath:main, electron:sha(electron), hosts:{} };
    try {
      result.package=process.argv[4] ? reusePackage(process.argv[4]) : await build();
      result.hosts.studio=await verifyHost('studio',result.package,batch);
      // Only the project copy created by prepare is temporarily moved while the ZIP runs.
      const offline = join(run,'project-offline');
      assert.equal(fs.realpathSync(root),root); assert(!fs.existsSync(offline));
      fs.renameSync(root,offline);
      try { result.hosts.player=await verifyHost('player',result.package,batch); }
      finally { fs.renameSync(offline,root); }
      assert.equal(runtimeProjectRevision(root),result.package.revision);
      const roster = s => [s.x,s.births,s.liveNodes,s.coldInstances,s.worldObjects,s.identitiesSha256];
      assert.deepEqual(result.hosts.player.states.map(roster),result.hosts.studio.states.map(roster));
      result.status='PASS';
    } catch(error) { result.status='FAIL'; result.error=String(error.stack ?? error); throw error; }
    finally { write(join(batch,'result.json'),result); }
  } else throw Error('Expected prepare, author <run>, or verify <run>');
}
console.log(run);
await dispatch();
