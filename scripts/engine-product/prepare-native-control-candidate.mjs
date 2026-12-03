/** Isolated control layout from an actually exercised Studio bundle. */
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const read = p => JSON.parse(readFileSync(p,'utf8'));
const candidatePath = resolve(process.argv[2]), proofPath = resolve(process.argv[3]), buildPath = resolve(process.argv[4]);
const candidate = read(candidatePath), proof = read(proofPath), build = read(buildPath);
assert.equal(candidate.identity,'engine-studio-memory-candidate/1');assert.equal(candidate.status,'PREPARED_NOT_RUN');
assert.equal(proof.status,'PASS');assert.equal(proof.scope,'ACTUAL_BOOTSTRAP_WORKBENCH_FUNCTIONAL_NOT_MEMORY_QUALIFICATION');
for (const k of ['failures','skips','changedInputs']) assert.deepEqual(proof[k],[]);
assert.equal(proof.cases.length,1);assert.equal(proof.cases[0].status,'PASS');
const detail = proof.cases[0].details;
assert.equal(detail.cycles,3);assert.equal(detail.frames,360);assert.equal(detail.staticPixelPairs,6);
const methodPath = join(dirname(detail.receipt),'specialization.json'), method = read(methodPath);
assert.equal(resolve(method.appRoot),resolve(candidate.appRoot));
assert.equal(build.identity,'native-control-launcher-build/1');assert.equal(build.status,'BUILT_NOT_QUALIFIED');
assert.equal(build.isolatedTarget,true);assert.equal(build.installed,false);assert.equal(build.published,false);
const bindings = {};
for (const map of [candidate.sources,candidate.binaries,candidate.fixture,proof.hashes,proof.artifactHashes,build.hashes,{[build.executable]:build.binarySha256}]) {
  for (const [p,h] of Object.entries(map)) {
    if (Object.hasOwn(bindings,p)) assert.equal(bindings[p],h,p);
    assert.equal(hashFile(p),h,p);bindings[p]=h;
  }
}
for (const [p,h] of Object.entries(candidate.binaries)) assert.equal(method.binaries[p],h,p);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/native-control-candidate-'));
const appRoot = join(out,'app'), copies = [];
function linkFile(source,target) {
  mkdirSync(dirname(target),{recursive:true});linkSync(source,target);
  const sha256 = hashFile(source);assert.equal(hashFile(target),sha256);
  bindings[source] = sha256;bindings[target] = sha256;copies.push({source,target,sha256});
}
function linkTree(source,target) {
  for (const item of readdirSync(source,{withFileTypes:true})) {
    const a=join(source,item.name),b=join(target,item.name);
    assert(!item.isSymbolicLink(),'Unexpected nested resource link: '+a);
    if (item.isDirectory()) linkTree(a,b);else linkFile(a,b);
  }
}
// Do not recursively follow the candidate's target junction into build caches.
for (const name of ['assets','dist','schemas','templates','third-party']) linkTree(join(candidate.appRoot,name),join(appRoot,name));
linkTree(resolve('node_modules/typescript'),join(appRoot,'node_modules/typescript'));
for (const name of ['kernelctl','game-runtime','ai-game-player','ui-runtime-v2','studio-host-clock','studio-compute-guard'])
  linkFile(resolve('target/debug',name+'.exe'),join(appRoot,'bin',name+'.exe'));
linkFile(build.executable,join(appRoot,'bin',basename(build.executable)));
const config = join(out,'config.json'), copiesPath = join(out,'copies.json');
writeFileSync(copiesPath,JSON.stringify(copies,null,2)+'\n');
await runEngineGate('N08','engine-product-development/1','native-control-candidate','ORDINARY_BUNDLE_PROVENANCE_NOT_NEW_WORKLOAD_ACCEPTANCE',[
  {id:'same-exercised-bundle-and-isolated-current-native-launcher',run(){
    for (const name of ['main/main.js','engine-mcp/server.js','compute-service/host.js','changeset-preview-worker/worker.js','workspace-lock-worker/worker.js']) {
      const old=join(candidate.appRoot,'dist/electron',name),copied=join(appRoot,'dist/electron',name);
      assert.equal(hashFile(copied),candidate.binaries[old]);
    }
    writeFileSync(config,JSON.stringify({identity:'engine-native-control-candidate/1',appRoot,originalAppRoot:candidate.appRoot,
      candidate:candidatePath,ordinaryEntryProof:proofPath,launcherBuild:buildPath,launcher:join(appRoot,'bin','aigame-mcp.exe'),
      runtimeExecutable:candidate.electron,installed:false,published:false,activeClientReplaced:false,
      qualification:'NOT_RUN',scope:'Exact exercised Studio bundles in a new layout; new current native MCP binary. No new UI, Copilot or memory acceptance.'},null,2)+'\n');
    return {appRoot,config,copies:copiesPath,cycles:3,frames:360,staticPixelPairs:6,newUiRun:false};
  }},
],[process.argv[1],candidatePath,proofPath,methodPath,buildPath,copiesPath,
  'docs/development/contracts/N08-NATIVE-CONTROL-ENTRY-ADAPTER.md',...Object.keys(bindings)],()=>[config,copiesPath]);
