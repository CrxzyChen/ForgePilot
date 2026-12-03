import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launcherSpec } from './r17-launcher-envelope-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-NATIVE-LAUNCHER-BASELINE-v1.json',profile=readJson(profilePath);
const parent=resolve('artifacts/engine-functional/r17-native-launcher-adapter');mkdirSync(parent,{recursive:true});
const root=mkdtempSync(join(parent,'fixture-')),project=join(root,'project'),runtime=resolve('node_modules/electron/dist/electron.exe');
mkdirSync(project);
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-native-launcher-adapter',
  'PRIVATE_OBSERVER_WIRING_ONLY_NO_RUNTIME_OR_TIMING_ACCEPTANCE',[
  {id:'production-bin-launch-contract',run(){
    const app=join(root,'bin-layout');mkdirSync(join(app,'bin'),{recursive:true});
    const spec=launcherSpec(project,{applicationRoot:app,runtimeExecutable:runtime});
    assert.equal(spec.command,join(app,'bin/aigame-mcp.exe'));
    assert.deepEqual(spec.args,['--project','.']);assert.equal(spec.cwd,project);
    assert.equal(spec.env.AIGAME_STUDIO_NODE_RUNTIME,runtime);
    assert.equal(spec.env.AIGAME_STUDIO_ENGINE_MCP_SERVER,join(app,'dist/electron/engine-mcp/server.js'));
    for(const [key,name] of [['KERNEL_CLI','kernelctl'],['GAME_RUNTIME','ai-game-player'],['WORLD_RUNTIME','game-runtime']])
      assert.equal(spec.env['AIGAME_STUDIO_'+key],join(app,'bin',name+'.exe'));
    assert.equal(spec.env.AIGAME_STUDIO_THREAD_BINDING,'');
    assert.equal(spec.env.AIGAME_STUDIO_ASSET_BROKER_TOKEN,undefined);
    assert.equal(spec.default_tools_approval_mode,'auto');return {ordinaryProductionConfig:true,launched:false};
  }},
  {id:'production-development-path-and-relative-rejection',run(){
    const app=join(root,'development-layout');mkdirSync(app);
    assert.equal(launcherSpec(project,{applicationRoot:app,runtimeExecutable:runtime}).command,join(app,'target/debug/aigame-mcp.exe'));
    assert.throws(()=>launcherSpec('.', {applicationRoot:app,runtimeExecutable:runtime}));
    return {explicitAbsoluteProjectRequired:true,launched:false};
  }},
  {id:'original-phase-actor-assertions-preserved',run(){
    assert.equal(hashFile(profile.baselineActor.path),profile.baselineActor.sha256);
    const old=readFileSync(profile.baselineActor.path,'utf8'),current=readFileSync('scripts/engine/measure-r17-native-launcher-baseline.mjs','utf8');
    const body=text=>text.slice(text.indexOf('async function actor(seed){'),text.indexOf("await runEngineGate(")).replaceAll('\r\n','\n');
    assert.equal(body(current).replace("artifacts.push(transcript+'-launch.json');\n ",''),body(old));
    const original=readJson(profile.baselineProfile);
    for(const key of ['fixture','presets','warmOperations','measuredOperationsPerPreset','journeyCycles'])assert.deepEqual(profile[key],original[key]);
    assert.equal(profile.formalAdmission,false);assert.equal(profile.qualification,'NOT_RUN');
    return {exactOriginalActorBodyPreserved:true,addition:'Safe launch receipt only',runtime:'NOT_RUN'};
  }},
  {id:'preparation-rejects-unfinished-matrix-before-build',run(){
    const path=join(root,'unfinished-matrix.json');writeFileSync(path,JSON.stringify({status:'RUNNING'}));
    const result=spawnSync(process.execPath,['scripts/engine/prepare-r17-native-launcher-baseline.mjs',path,join(root,'deliberately-absent-receipt.json')],
      {encoding:'utf8',windowsHide:true,timeout:5000});
    assert.equal(result.error,undefined);assert.equal(result.status,1);
    assert.match(result.stderr,/Complete the existing fixed matrix before preparation\/build\/measurement/u);
    assert.doesNotMatch(result.stderr,/ENOENT/u);
    return {unfinishedMatrixRejected:true,receiptNotRead:true,runtime:'NOT_RUN'};
  }},
],[process.argv[1],profilePath,profile.baselineProfile,profile.baselineActor.path,
  'scripts/engine/r17-launcher-envelope-client.mjs','scripts/engine/measure-r17-native-launcher-baseline.mjs',
  'scripts/engine/prepare-r17-native-launcher-baseline.mjs','studio/electron/engine-mcp-launch.ts']);
