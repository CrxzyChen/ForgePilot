import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';
import { build } from 'esbuild';
import { StudioGameBuildService } from '../../studio/workspace/studio-game-build-service.ts';
import { StudioLanguageService } from '../../studio/workspace/studio-language-service.ts';
import { commandResult } from '../../studio/commands/command-result.ts';
import { measurementClient } from './r17-measurement-mcp-client.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const profilePath='docs/testing/R17-COMPILE-DIAGNOSTICS-v1.json',profile=readJson(profilePath),fixture=readJson(profile.fixture);
const preparedPath=process.argv[2]??profile.baselineDelivery,prepared=readJson(preparedPath),delivery={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const [p,h] of Object.entries(delivery))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-compile-diagnostics');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),rows=[],artifacts=[];
const reference=ts.transpileModule(profile.source,{fileName:profile.path,reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,strict:true}});
const expected=(reference.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error).map(d=>{
  assert(d.file&&d.start!==undefined&&d.length!==undefined);const start=d.file.getLineAndCharacterOfPosition(d.start),end=d.file.getLineAndCharacterOfPosition(d.start+d.length);
  return{path:profile.path,code:`TS${d.code}`,message:ts.flattenDiagnosticMessageText(d.messageText,'\n'),severity:'error',source:'typescript',location:{status:'AVAILABLE',line:start.line+1,column:start.character+1,endLine:end.line+1,endColumn:end.character+1}};
});
assert.equal(expected.length,2);
const deps=await build({entryPoints:[process.argv[1],'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],profilePath,profile.contract,profile.fixture,preparedPath,process.execPath,'node_modules/typescript/package.json','node_modules/typescript/lib/typescript.js',...Object.keys(delivery),...Object.keys(deps.metafile.inputs)]);
const jobs=fixture.presets.flatMap(seed=>profile.entries.map(entry=>{
  const root=join(out,seed.preset,entry);mkdirSync(root,{recursive:true});
  for(const [p,h] of Object.entries(seed.sourceHashes)){const source=join(seed.root,p);assert.equal(hashFile(source),h);inputs.add(source);const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);inputs.add(target);}
  return{root,entry,seed};
}));
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,profile:profilePath,expected,typescriptVersion:ts.version,preparedDelivery:preparedPath,qualification:'NOT_RUN'},null,2)+'\n');inputs.add(preactor);artifacts.push(preactor);
const flush=()=>{const path=join(out,'observations.json');writeFileSync(path,JSON.stringify(rows,null,2)+'\n');if(!artifacts.includes(path))artifacts.push(path);};
await runEngineGate('R17','r17-studio-ai-delivery/1','compile-diagnostics','BASELINE',jobs.map(({root,entry,seed})=>({id:`${seed.preset}/${entry}`,async run(){
  const row={preset:seed.preset,entry,root,expected};rows.push(row);
  const file=join(root,profile.path),original=readFileSync(file),transcript=join(root,'wire.jsonl');
  const client=entry==='human-service'?null:measurementClient(root,transcript,entry,prepared,profile,join(root,'compute'));
  if(client)artifacts.push(transcript,transcript+'-launch.json');
  const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'});
  try{
    writeFileSync(file,profile.source);
    if(client){const wire=await client.call('build.windows',{profile:'development'});row.failed=wire.reply.result;row.error=wire.reply.result.structuredContent;}
    else{row.failed=await commandResult(()=>service.execute('build.windows',{profile:'development'}));row.error=row.failed.error;}
    row.noOutput=!existsSync(join(root,'out'))&&!existsSync(join(root,'.aigame/local/builds/development.json'));
    writeFileSync(file,original);
    row.recoveredDiagnostics=client?(await client.call('diagnostics.list',{path:profile.path})).reply.result.structuredContent:new StudioLanguageService(root).diagnostics(profile.path);
    row.sourceRestored=Object.entries(seed.sourceHashes).every(([p,h])=>hashFile(join(root,p))===h);flush();
    assert.equal(client?row.failed.isError:row.failed.ok===false,true);assert.equal(row.error.code,'NATIVE_COMPILE_FAILED');assert.equal(row.error.message,profile.path);
    assert.equal(row.error.details?.version,'native-compile-diagnostics/1');assert.equal(row.error.details.path,profile.path);assert.equal(row.error.details.diagnosticsStatus,'COMPLETE');assert.deepEqual(row.error.details.diagnostics,expected);
    assert(row.noOutput&&row.sourceRestored);assert(Array.isArray(row.recoveredDiagnostics)&&!row.recoveredDiagnostics.some(d=>d.severity==='error'));
    row.status='PASS';return{diagnostics:2,exactCodesMessagesUtf16Spans:true,noOutput:true,sourceRestored:true,recovered:true};
  }catch(error){row.status='FAIL';row.assertion=String(error.stack??error);throw error;}
  finally{writeFileSync(file,original);if(client)await client.close();flush();}
}})),[...inputs],()=>artifacts);
