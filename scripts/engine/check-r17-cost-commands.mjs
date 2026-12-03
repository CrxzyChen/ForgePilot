import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { NativeSessionHost } from '../../studio/workspace/session-host-service.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-COST-COMMANDS-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture);
const preparedPath=process.argv[2]??profile.baselineDelivery,prepared=readJson(preparedPath);
const delivery={...prepared.sources,...prepared.copied,...prepared.hashes};
// Historical source bindings are not relabelled current. Copied private files
// must still match; the execution gate separately binds the actual source entry.
for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-cost-commands');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),rows=[],artifacts=[];
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],profilePath,profile.contract,profile.fixture,preparedPath,process.execPath,...Object.keys(prepared.hashes),...Object.keys(deps.metafile.inputs),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe','target/debug/kernelctl.exe']);
const jobs=fixture.presets.flatMap(seed=>profile.entries.map(entry=>{
  const root=join(out,seed.preset,entry);mkdirSync(root,{recursive:true});
  for(const[p,h]of Object.entries(seed.sourceHashes)){const source=join(seed.root,p),target=join(root,p);assert.equal(hashFile(source),h);inputs.add(source);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);inputs.add(target);}
  return{root,seed,entry};
}));
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,preparedPath,preparedSourceBindingCount:Object.keys(delivery).length,contract:profile.contract,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');inputs.add(preactor);artifacts.push(preactor);
const observations=join(out,'observations.json');artifacts.push(observations);
const flush=()=>writeFileSync(observations,JSON.stringify(rows,null,2)+'\n');
await runEngineGate('R17','r17-studio-ai-delivery/1','cost-commands','BASELINE',jobs.map(({root,seed,entry})=>({id:`${seed.preset}/${entry}`,async run(){
  const row={preset:seed.preset,entry,root,requests:[]};rows.push(row);
  const registry=entry==='human-service'?new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
  const wire=join(root,'wire.jsonl'),client=registry?null:measurementClient(root,wire,entry,prepared,profile,join(root,'compute'));if(client)artifacts.push(wire,wire+'-launch.json');
  async function call(command,args={}){
    let response;
    if(client){const reply=(await client.call(command==='runtime.start'?'runtime.run':command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}
    else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}
    row.requests.push({command,args,...response});return response;
  }
  try{
    row.defaultStart=await call('runtime.start',{ticks:1,continuous:false});
    row.disabled=await call('runtime.read_costs',{domain:'systems'});
    row.enabled=await call('runtime.start',{ticks:1,continuous:false,costObservation:'native-cost-observation/1'});
    row.systems=await call('runtime.read_costs',{domain:'systems'});
    row.resources=await call('runtime.read_costs',{domain:'resource-fingerprints'});
    row.unsupported=await call('runtime.read_costs',{domain:'gpu-residency'});
    assert.equal(row.disabled.value?.status,'DISABLED');assert(row.enabled.value,JSON.stringify(row.enabled));
    assert.equal(row.systems.value?.status,'OBSERVED');assert.equal(row.resources.value?.status,'OBSERVED');
    assert.equal(row.systems.value.qualification,'NOT_EVALUATED');assert.equal(row.unsupported.value?.status,'UNAVAILABLE');assert.equal(row.unsupported.value.reason,'NOT_IMPLEMENTED');
    assert(row.systems.value.sample.data.records.length>0);assert(row.resources.value.sample.preparation.data.records.length>0);
    assert.equal(row.systems.value.sample.data.records[0].source,'scripts/neutral.ts');
    assert.equal(row.resources.value.sample.preparation.status,'PREPARED');
    const expected=structuredClone(row.systems.value);
    row.systems.value.sample.data.records[0].source='consumer-mutation.ts';
    row.repeated=await call('runtime.read_costs',{domain:'systems'});assert.deepEqual(row.repeated.value,expected);
    row.invalid=await call('runtime.start',{costObservation:'unknown/1',ticks:1,continuous:false});assert(row.invalid.error);
    row.preserved=await call('runtime.read_state');assert.equal(row.preserved.value.sessionId,row.enabled.value.sessionId);assert.equal(row.preserved.value.tick,1);
    row.advanced=await call('runtime.advance_ticks',{sessionId:row.enabled.value.sessionId,generation:row.enabled.value.generation,expectedTick:1,ticks:1});assert.equal(row.advanced.value?.tick,2);
    row.nextSample=await call('runtime.read_costs',{domain:'systems'});assert.equal(row.nextSample.value.sample.committedThroughTick,2);assert.equal(row.nextSample.value.sample.data.records[0].tick,1);
    row.restarted=await call('runtime.restart',{ticks:1,continuous:false});assert(row.restarted.value);assert.notEqual(row.restarted.value.sessionId,row.enabled.value.sessionId);
    row.restartDisabled=await call('runtime.read_costs',{domain:'resource-fingerprints'});assert.equal(row.restartDisabled.value?.status,'DISABLED');
    row.stopped=await call('runtime.stop');row.noSession=await call('runtime.read_costs',{domain:'systems'});assert.equal(row.noSession.value?.status,'NO_SESSION');
    for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(root,p)),h);
    row.status='PASS';return{systemRecords:expected.sample.data.records.length,resourceRecords:row.resources.value.sample.preparation.data.records.length,latestCommittedTick:2,defaultDisabled:true,unsupportedExplicit:true,invalidSelectionPreservesSession:true,detachedRead:true,restartDisables:true,stopClears:true,sourceUnchanged:true};
  }catch(error){row.status='FAIL';row.assertion=String(error.stack??error);throw error;}
  finally{try{if(registry){await registry.executeAsync('runtime.stop');registry.dispose();await NativeSessionHost.shutdownIdleWorkers();row.idleResidency=NativeSessionHost.poolResidency;}if(client){await client.call('runtime.stop',{});await client.close();}}finally{flush();}}
}})),[...inputs],()=>artifacts);
