import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { parseRestrictedReport } from '../../../studio/compiler/restricted-platform.ts';
import { RESTRICTED_PLATFORM_REQUEST_SCHEMA } from '../../../studio/contracts/restricted-platform.ts';
import { StudioGameBuildService } from '../../../studio/workspace/studio-game-build-service.ts';
import { verifyGamePackage } from '../../../studio/workspace/game-package-verification.ts';
import { createAuthoringParityMcp } from '../../../studio/capabilities/authoring-parity-mcp-client.ts';
import { desktopTarget } from '../../../studio/contracts/desktop-target.ts';
import { fontFixture } from '../fonts/fixture.mjs';
import { currentNativeProcesses } from '../desktop-platforms/processes.mjs';

const [bindingArg, attempt] = process.argv.slice(2), binding = JSON.parse(readFileSync(bindingArg));
const exe = resolve(dirname(bindingArg), binding.executable), sha = p => createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(exe), binding.sha256);
if (process.platform !== 'win32') chmodSync(exe, statSync(exe).mode | 0o100);
for (const [p,h] of Object.entries(binding.sources)) assert.equal(sha(p),h,p);
const out = resolve('artifacts/engine-product/N13', 'restricted-admission-' + attempt); mkdirSync(out);
const write = (name, value) => writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const inventory = () => {
  const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', "import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"], {encoding:'utf8',windowsHide:true});
  assert.equal(r.status,0,r.stderr); return JSON.parse(r.stdout);
};
const before = inventory(); write('host-inputs.json',before); assert.deepEqual(currentNativeProcesses(),[]);
const target = desktopTarget(process.platform,process.arch), split = target.indexOf('-'), host = {os:target.slice(0,split),arch:target.slice(split+1)};
const base = {version:'restricted-platform-request/1',kind:'console',port:'unavailable-target',mode:'interactive'}, cases=[];
const row = (name, details={}) => cases.push({name,status:'PASS',...details});
let client;
try {
  for (const kind of ['console','embedded']) for (const mode of ['interactive','headless']) {
    const request={...base,kind,mode}, r=spawnSync(exe,['--restricted-platform-preflight',JSON.stringify(request)],{encoding:'utf8',timeout:5000,maxBuffer:65536,windowsHide:true});
    assert.equal(r.status,0,r.stderr);const report=parseRestrictedReport(JSON.parse(r.stdout),request,host);
    row('native-'+kind+'-'+mode,{report});
  }
  for (const [name,args] of [
    ['missing',['--restricted-platform-preflight']], ['extra',['--restricted-platform-preflight',JSON.stringify(base),'--headless']],
    ['order',[JSON.stringify(base),'--restricted-platform-preflight']], ['oversize',['--restricted-platform-preflight',' '.repeat(4097)]],
    ['version',['--restricted-platform-preflight',JSON.stringify({...base,version:'restricted-platform-request/2'})]],
    ['sdk',['--restricted-platform-preflight',JSON.stringify({...base,sdk:'/fake/sdk'})]],
    ['path',['--restricted-platform-preflight',JSON.stringify({...base,port:'../sdk'})]],
    ['newline',['--restricted-platform-preflight',JSON.stringify({...base,port:'a\n'})]],
  ]) {
    const r=spawnSync(exe,args,{encoding:'utf8',timeout:5000,maxBuffer:65536,windowsHide:true});
    assert.notEqual(r.status,0,name);assert.match(r.stderr+r.stdout,/RESTRICTED_PLATFORM_/);row('native-reject-'+name);
  }
  const absent=join(out,'must-not-exist'), empty=new StudioGameBuildService({projectRoot:absent,runtimeExecutablePath:exe,engineVersion:'0.1.1'});
  for (const command of ['build.native','release.package','build.read_report',...(process.platform==='win32'?['build.windows']:[])]) {
    await assert.rejects(empty.execute(command,{target:base}),e=>e.code==='RESTRICTED_PLATFORM_UNAVAILABLE'&&e.details.report.runtimeCreated===false);
    assert.equal(existsSync(absent),false);row('service-no-side-effect-'+command);
  }
  await assert.rejects(empty.execute('build.native',{target:undefined}),e=>e.code==='RESTRICTED_PLATFORM_REQUEST');
  await assert.rejects(new StudioGameBuildService({projectRoot:absent,runtimeExecutablePath:join(out,'missing-player'),engineVersion:'0.1.1'}).execute('build.native',{target:base}),e=>e.code==='RESTRICTED_PLATFORM_PROBE_FAILED');
  row('malformed-and-missing-provider-rejected');
  const requestPath=join(out,'request.json');writeFileSync(requestPath,JSON.stringify(base));
  const cli=spawnSync(process.execPath,['packaging/restricted/preflight.mjs',exe,requestPath],{encoding:'utf8',windowsHide:true,timeout:10000});
  assert.equal(cli.status,2,cli.stderr);parseRestrictedReport(JSON.parse(cli.stdout),base,host);row('export-preflight-exit-two');
  const root=join(out,'project');mkdirSync(root);fontFixture(root);
  const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:exe,engineVersion:'0.1.1',uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  await assert.rejects(service.execute('build.native',{profile:'release',target:base}),e=>e.code==='RESTRICTED_PLATFORM_UNAVAILABLE');
  assert.equal(existsSync(join(root,'out')),false);
  client=createAuthoringParityMcp({projectRoot:root,entry:resolve('studio/server/engine-mcp-server.ts'),kernelCliPath:join(out,'unused-kernel'),worldRuntimePath:join(out,'unused-world'),playerPath:exe});
  const tools=await client.listTools();assert.deepEqual(tools.tools.find(t=>t.name==='build.native').inputSchema.properties.target,RESTRICTED_PLATFORM_REQUEST_SCHEMA);
  const rejected=await client.call('build.native',{profile:'release',target:base},true);
  assert.equal(rejected.code,'RESTRICTED_PLATFORM_UNAVAILABLE');parseRestrictedReport(rejected.details.report,base,host);
  assert.equal(existsSync(join(root,'out')),false);row('ordinary-mcp-structured-refusal',{error:rejected});
  await client.close();client=undefined;
  const report=await service.execute('build.native',{profile:'release'});assert.equal(report.ok,true);assert.equal(report.target,target);
  const verified=await verifyGamePackage({projectRoot:root,runtimeExecutablePath:exe,profile:'release',expectedZipSha256:report.zipSha256});
  row('same-service-normal-export-after-refusal',{report,verified});
  assert.deepEqual(currentNativeProcesses(),[]);assert.deepEqual(inventory(),before);
  for (const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
  write('result.json',{status:'PASS_REFUSAL_AND_EXISTING_DESKTOP',binarySha256:binding.sha256,sourcesUnchanged:true,target,cases,
    restrictedTargetAcceptance:'NOT_RUN',sdkLicense:'NOT_PROVIDED',targetDevice:'NOT_PROVIDED',performance:'NOT_QUALIFIED',retirement:{queryProcessesExited:true,mcpClosed:true,nativeProcesses:[]}});
  console.log('PASS',target,cases.length,'preflight and original export cases; restricted target NOT_RUN');
} catch (error) {
  write('failure.json',{status:'FAIL',cases,error:String(error),stack:error.stack});throw error;
} finally { if(client)await client.close(); }
