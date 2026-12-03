import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath=process.argv[2]??'docs/testing/R17-DISCOVERY-REVISION-v1.json';
const profile=readJson(profilePath),fixture=readJson(profile.fixture),prepared=readJson(profile.preparedDelivery);
assert.equal(fixture.version,'r17-neutral-authoring-source/5');
const delivery={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const [p,h] of Object.entries(delivery))assert.equal(hashFile(p),h,p);
mkdirSync('artifacts/engine-functional/r17-discovery-revision',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r17-discovery-revision/run-'));
const dependencies=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],profilePath,profile.fixture,profile.preparedDelivery,process.execPath,'package-lock.json',...Object.keys(delivery),...Object.keys(dependencies.metafile.inputs)]);
const jobs=[];
for(const preset of profile.presets){
  const seed=fixture.presets.find(row=>row.preset===preset);
  for(const entry of profile.entries){
    const root=join(out,preset,entry);mkdirSync(root,{recursive:true});
    for(const [p,h] of Object.entries(seed.sourceHashes)){
      const source=join(seed.root,p);assert.equal(hashFile(source),h,source);inputs.add(source);
      const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);inputs.add(target);
    }
    jobs.push({preset,entry,root,sourceHashes:seed.sourceHashes});
  }
}
const observations=[],artifacts=[],references=new Map();
const raw=join(out,'observations.json');
const flush=()=>{writeFileSync(raw,JSON.stringify(observations,null,2)+'\n');};flush();artifacts.push(raw);
function checked(value){
  assert.equal(value.state,'selection-checked');assert.equal(value.implementation,'partial');
  assert.equal(value.qualification,'NOT_EVALUATED');assert.equal(value.evidence.status,'NOT_BOUND');
  assert.equal(value.evidence.executionRevision,null);assert.equal(value.sdkVersion,'game-sdk/2');
  assert(value.operations.length>0);assert(value.operations.every(o=>o.instrumentation==='NOT_IMPLEMENTED'));
}
const result=await runEngineGate('R17','r17-studio-ai-delivery/1','discovery-revision','BASELINE',jobs.map(job=>({id:job.preset+'/'+job.entry,async run(){
  const {root,preset,entry}=job,manifest=join(root,'scripts/runtime.json'),bytes=readFileSync(manifest),stat=statSync(manifest);
  const transcript=join(root,'wire.jsonl');let registry,client;
  const row={preset,entry,root,sourceHashes:job.sourceHashes,calls:[]};observations.push(row);flush();
  if(entry==='human-registry')registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  else{client=measurementClient(root,transcript,entry,prepared,profile,join(root,'compute'));artifacts.push(transcript,transcript+'-launch.json');}
  async function call(name,label){
    let value;
    if(registry)value=(await registry.executeAsync(name,{})).data;
    else{const wire=await client.call(name,{});assert.equal(Boolean(wire.reply.result.isError),false,JSON.stringify(wire.reply));value=wire.reply.result.structuredContent;}
    row.calls.push({label,name,value});flush();return value;
  }
  try{
    const sdk=await call('runtime.sdk.describe','initial');checked(sdk);
    const components=await call('component.types','components');assert(Array.isArray(components));
    const types=[...new Set(readJson(join(root,'scenes/main.game.json')).objects.flatMap(o=>o.components.map(c=>c.type)))];
    for(const type of types)assert(components.some(c=>c.type===type),type);
    for(const c of components){assert.equal(c.runtimeSupport.qualification,'NOT_EVALUATED');assert(['available','unsupported','not-selected','invalid-configuration','unverified'].includes(c.runtimeSupport.state));}
    row.selectedTypes=types;
    const reference={sdk,components};if(!references.has(preset))references.set(preset,reference);else assert.deepEqual(reference,references.get(preset));
    const text=bytes.toString('utf8');assert.equal((text.match(/game-project\/10/g)??[]).length,1);
    const invalid=Buffer.from(text.replace('game-project/10','game-project/99'));assert.equal(invalid.length,bytes.length);
    writeFileSync(manifest,invalid);utimesSync(manifest,stat.atime,stat.mtime);
    row.mutation={originalSha256:hashFile(join(fixture.presets.find(s=>s.preset===preset).root,'scripts/runtime.json')),invalidSha256:hashFile(manifest),bytes:bytes.length,originalMtimeMs:stat.mtimeMs,changedMtimeMs:statSync(manifest).mtimeMs};
    assert(Math.abs(row.mutation.changedMtimeMs-stat.mtimeMs)<1);
    const bad=await call('runtime.sdk.describe','same-size-same-mtime-invalid-version');
    assert.equal(bad.state,'invalid-configuration');assert.equal(bad.sdkVersion,null);assert.equal(bad.protocol,null);
    assert.deepEqual(bad.operations,[]);assert.deepEqual(bad.evidence.checks,[]);assert.equal(bad.qualification,'NOT_EVALUATED');assert.equal(bad.evidence.status,'NOT_BOUND');
    writeFileSync(manifest,bytes);utimesSync(manifest,stat.atime,stat.mtime);
    const restored=await call('runtime.sdk.describe','restored');assert.deepEqual(restored,sdk);
    for(const [p,h] of Object.entries(job.sourceHashes))assert.equal(hashFile(join(root,p)),h,p);
    row.status='PASS';return {root,selectedTypes:types.length,completeDescriptors:4,executionEvidence:'NOT_BOUND',qualification:'NOT_EVALUATED'};
  }catch(error){row.status='FAIL';row.error=String(error.stack??error);throw error;}
  finally{writeFileSync(manifest,bytes);utimesSync(manifest,stat.atime,stat.mtime);registry?.dispose();if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
console.log(JSON.stringify({gate:join(result.output,'result.json'),raw:out,status:result.report.status}));
