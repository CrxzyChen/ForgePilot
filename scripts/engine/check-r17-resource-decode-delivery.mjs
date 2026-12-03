import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {commandError} from '../../studio/commands/command-result.ts';
import {builtinComponentCapabilities} from '../../studio/contracts/component-definitions.ts';
import {createAudio2PublicFixture} from './audio2-public-fixture.ts';
import {measurementClient} from './r17-measurement-mcp-client.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const contract='docs/design/R17-RESOURCE-DECODE-DELIVERY-v2.json',profilePath='docs/testing/R17-COST-COMMANDS-v1.json',profile=readJson(profilePath);
const fixture=readJson(profile.fixture),preparedPath=process.argv[2]??'artifacts/engine-functional/r17-mcp-output-native/prepared-d65nA1/prepared.json',prepared=readJson(preparedPath);
for(const[p,h]of Object.entries(prepared.hashes))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-resource-decode-delivery');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),rows=[],artifacts=[];
const mixed=createAudio2PublicFixture(join(out,'mixed-source'),'mixed'),scene=readJson(join(mixed.root,mixed.manifest.scene));
const descriptors=builtinComponentCapabilities(['core','2d']).flatMap(c=>c.components),component=type=>({id:'cost:'+type.split(':')[1],type,enabled:true,data:Object.fromEntries(descriptors.find(d=>d.type===type).fields.map(f=>[f.name,structuredClone(f.default)]))});
const sprite={id:'cost:sprite',name:'Cost sprite',parentId:null,enabled:true,visible:true,locked:false,order:scene.objects.length,components:[component('core:transform2d'),component('render:sprite2d')]};sprite.components[1].data.texture=mixed.imageResource.id;scene.objects.push(sprite);
mixed.manifest.builtin_components=[...new Set([...mixed.manifest.builtin_components,'core:transform2d','render:sprite2d'])];mixed.manifest.rendering={version:'native-scene-render/1'};
writeFileSync(join(mixed.root,mixed.manifest.scene),JSON.stringify(scene,null,2)+'\n');writeFileSync(join(mixed.root,'scripts/runtime.json'),JSON.stringify(mixed.manifest,null,2)+'\n');
const mixedHashes=Object.fromEntries(readdirSync(mixed.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const path=join(e.parentPath,e.name);return[path.slice(mixed.root.length+1),hashFile(path)];}));
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts','studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],contract,'docs/testing/R17-RESOURCE-DECODE-DELIVERY-FIXTURE-CORRECTION-v1.json',profilePath,profile.fixture,preparedPath,process.execPath,...Object.keys(prepared.hashes),...Object.keys(deps.metafile.inputs),'target/debug/game-runtime.exe','target/debug/ai-game-player.exe']);
const jobs=[...fixture.presets,{preset:'mixed-images',root:mixed.root,sourceHashes:mixedHashes}].flatMap(seed=>profile.entries.map(entry=>{const root=join(out,seed.preset,entry);mkdirSync(root,{recursive:true});for(const[p,h]of Object.entries(seed.sourceHashes)){const source=join(seed.root,p),target=join(root,p);assert.equal(hashFile(source),h);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);inputs.add(source);inputs.add(target);}return{root,seed,entry};}));
const raw=join(out,'observations.json');artifacts.push(raw);const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');
await runEngineGate('R17','r17-studio-ai-delivery/1','resource-decode-delivery','BASELINE',jobs.map(({root,seed,entry})=>({id:`${seed.preset}/${entry}`,async run(){
 const row={preset:seed.preset,entry,root,requests:[]};rows.push(row);
 const registry=entry==='human-service'?new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}):null;
 const wire=join(root,'wire.jsonl'),client=registry?null:measurementClient(root,wire,entry,prepared,profile,join(root,'compute'));if(client)artifacts.push(wire,wire+'-launch.json');
 async function call(command,args={}){let response;if(client){const reply=(await client.call(command==='runtime.start'?'runtime.run':command,args)).reply.result;response=reply.isError?{error:reply.structuredContent}:{value:reply.structuredContent};}else{try{response={value:(await registry.executeAsync(command,args)).data};}catch(error){response={error:commandError(error)};}}row.requests.push({command,args,...response});return response;}
 try{
  row.start=await call('runtime.start',{ticks:1,continuous:false,costObservation:'native-cost-observation/2'});assert(row.start.value,JSON.stringify(row.start));
  row.decode=await call('runtime.read_costs',{domain:'resource-decode'});const report=row.decode.value;assert.equal(report?.status,'OBSERVED');assert.equal(report.qualification,'NOT_EVALUATED');assert(Buffer.byteLength(JSON.stringify(report))<=1048576);
  const prep=report.sample.preparation;assert.equal(prep.version,'native-resource-decode-preparation/1');assert.equal(prep.status,'PREPARED');assert.equal(prep.scope,'synchronous-compiler-preparation');
  assert.equal(prep.compiler.format,'native-resource-preparation-phase-cost/1');assert.equal(prep.player.format,'native-player-image-preparation-cost/1');assert(prep.compiler.records.some(r=>r.phase==='audio-pcm-decode'));
  assert.equal(prep.player.records.length,seed.preset==='mixed-images'?2:0);assert(prep.player.records.every(r=>r.phase==='model-image-decode'&&r.succeeded&&r.outputPayloadBytes===1024));
  const expected=structuredClone(report);if(registry)report.sample.preparation.compiler.records[0].references[0].id='resource:consumer-mutated';row.repeated=await call('runtime.read_costs',{domain:'resource-decode'});assert.deepEqual(row.repeated.value,expected);row.decode=expected;
  row.systems=await call('runtime.read_costs',{domain:'systems'});row.fingerprints=await call('runtime.read_costs',{domain:'resource-fingerprints'});assert.equal(row.systems.value?.status,'OBSERVED');assert.equal(row.fingerprints.value?.status,'OBSERVED');assert.equal(row.fingerprints.value.sample.preparation.version,'native-resource-preparation-cost/1');
  row.invalid=await call('runtime.start',{costObservation:'native-cost-observation/999',ticks:1,continuous:false});assert(row.invalid.error);row.state=await call('runtime.read_state');assert.equal(row.state.value.sessionId,row.start.value.sessionId);
  row.warm=await call('runtime.restart',{ticks:1,continuous:false,costObservation:'native-cost-observation/2'});assert(row.warm.value);row.warmDecode=await call('runtime.read_costs',{domain:'resource-decode'});assert.equal(row.warmDecode.value?.status,'OBSERVED');assert.notEqual(row.warm.value.sessionId,row.start.value.sessionId);assert.equal(row.warmDecode.value.sample.preparation.compiler.records.length,prep.compiler.records.length);assert.equal(row.warmDecode.value.sample.preparation.player.records.length,prep.player.records.length);
  await call('runtime.stop');row.v2Stopped=await call('runtime.read_costs',{domain:'resource-decode'});assert.equal(row.v2Stopped.value?.status,'NO_SESSION');
  row.v1=await call('runtime.restart',{ticks:1,continuous:false,costObservation:'native-cost-observation/1'});assert(row.v1.value);row.unavailable=await call('runtime.read_costs',{domain:'resource-decode'});assert.equal(row.unavailable.value?.status,'UNAVAILABLE');
  row.default=await call('runtime.restart',{ticks:1,continuous:false});assert(row.default.value);row.disabled=await call('runtime.read_costs',{domain:'systems'});assert.equal(row.disabled.value?.status,'DISABLED');
  await call('runtime.stop');row.stopped=await call('runtime.read_costs',{domain:'resource-decode'});assert.equal(row.stopped.value?.status,'UNAVAILABLE');
  for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(root,p)),h);row.status='PASS';return{compilerRecords:prep.compiler.records.length,playerRecords:prep.player.records.length,restartRecords:row.warmDecode.value.sample.preparation.compiler.records.length,version1Unchanged:true,detached:true,invalidPreserves:true};
 }catch(error){row.status='FAIL';row.assertion=String(error.stack??error);throw error;}
 finally{try{if(registry){await registry.executeAsync('runtime.stop');registry.dispose();await NativeSessionHost.shutdownIdleWorkers();}if(client){await client.call('runtime.stop',{});await client.close();}}finally{flush();}}
}})),[...inputs],()=>artifacts);
