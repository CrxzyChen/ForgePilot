import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-BUILD-RESOURCE-DIAGNOSTICS-v1.json',profile=readJson(profilePath);
const preparedPath=process.argv[2]??profile.baselineDelivery,prepared=readJson(preparedPath),fixture=readJson(profile.fixture);
const delivery={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const [p,h] of Object.entries(delivery))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-build-resource-diagnostics');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),observations=[],artifacts=[];
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],profilePath,preparedPath,profile.fixture,process.execPath,...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
const jobs=fixture.presets.flatMap(seed=>profile.entries.map(entry=>{
  const root=join(out,seed.preset,entry);mkdirSync(root,{recursive:true});
  for(const [p,h] of Object.entries(seed.sourceHashes)){
    const source=join(seed.root,p);assert.equal(hashFile(source),h);inputs.add(source);
    const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);inputs.add(target);
  }
  return{root,entry,seed};
}));
const raw=join(out,'observations.json');artifacts.push(raw);
const flush=()=>writeFileSync(raw,JSON.stringify(observations,null,2)+'\n');flush();
await runEngineGate('R17','r17-studio-ai-delivery/1','build-resource-diagnostics','BASELINE',jobs.map(({root,entry,seed})=>({id:seed.preset+'/'+entry,async run(){
  const row={preset:seed.preset,entry,root,calls:[]};observations.push(row);flush();
  const paths=['build/windows.development.json','build/windows.release.json','assets/neutral-tone.wav','assets/native-resources.json'];
  const original=new Map(paths.map(p=>[p,readFileSync(join(root,p))]));
  const transcript=join(root,'wire.jsonl');
  const client=entry==='human-service'?null:measurementClient(root,transcript,entry,prepared,profile,join(root,'compute'));
  if(client)artifacts.push(transcript,transcript+'-launch.json');
  const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'});
  async function failure(label){
    let error;
    if(client){const result=(await client.call('build.windows',{profile:'development'})).reply.result;error=result.isError?result.structuredContent:{unexpectedSuccess:result.structuredContent};}
    else try{error={unexpectedSuccess:await service.execute('build.windows',{profile:'development'})};}catch(e){error={code:e.code??e.name,message:e.message,details:e.details};}
    row.calls.push({label,error});flush();return error;
  }
  try{
    writeFileSync(join(root,paths[0]),'{"version":');await failure('invalid-config');
    unlinkSync(join(root,paths[0]));unlinkSync(join(root,paths[1]));await failure('missing-config');
    for(const p of paths.slice(0,2))writeFileSync(join(root,p),original.get(p));
    const audio=Buffer.from(original.get(paths[2]));audio[44]^=1;writeFileSync(join(root,paths[2]),audio);
    row.actualHash=createHash('sha256').update(audio).digest('hex');
    const catalog=JSON.parse(original.get(paths[3]).toString('utf8'));
    const resource=catalog.resources.find(r=>r.projectPath===paths[2]);assert(resource);
    row.resourceId=resource.id;row.expectedHash=resource.sourceHash;
    await failure('source-hash');resource.derivedHash=resource.sourceHash;resource.sourceHash='0'.repeat(64);
    writeFileSync(join(root,paths[3]),JSON.stringify(catalog));await failure('derived-hash');
    for(const [p,bytes] of original)writeFileSync(join(root,p),bytes);
    const diagnostics=client?(await client.call('diagnostics.list',{path:'scripts/neutral.ts'})).reply.result.structuredContent:new StudioLanguageService(root).diagnostics('scripts/neutral.ts');
    row.recoveredDiagnostics=diagnostics;assert(Array.isArray(diagnostics));assert(!diagnostics.some(d=>d.severity==='error'));
    row.noOutput=!existsSync(join(root,'out'))&&!existsSync(join(root,'.aigame/local/builds/development.json'));assert(row.noOutput);
    row.sourceRestored=Object.entries(seed.sourceHashes).every(([p,h])=>hashFile(join(root,p))===h);assert(row.sourceRestored);
    const [invalid,missing,source,derived]=row.calls.map(c=>c.error);
    assert.equal(invalid.code,'BUILD_CONFIG_INVALID');assert.equal(missing.code,'BUILD_CONFIG_READ_FAILED');
    for(const [error,path,cause] of [[invalid,paths[0],'SyntaxError'],[missing,paths[1],'ENOENT']]){
      assert.equal(error.details.path,path);assert.equal(error.details.operation,'build.windows');assert.equal(error.details.profile,'development');
      assert.equal(error.details.cause.code,cause);assert(error.details.cause.message.length>0);
    }
    for(const [error,field] of [[source,'sourceHash'],[derived,'derivedHash']]){
      assert.equal(error.code,'NATIVE_RESOURCE_HASH_MISMATCH');assert.deepEqual(error.details,{resourceId:resource.id,path:paths[2],catalogPath:paths[3],field,expectedHash:row.expectedHash,actualHash:row.actualHash});
    }
    row.status='PASS';return{structuredConfigErrors:2,addressedResourceErrors:2,sourceRestored:true,noOutput:true,subsequentDiagnosticsUsable:true};
  }catch(error){row.status='FAIL';row.assertion=String(error.stack??error);throw error;}
  finally{for(const [p,bytes] of original)writeFileSync(join(root,p),bytes);if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
