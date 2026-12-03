import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import Ajv from 'ajv';
import schema from '../../schemas/native-project-replay.schema.json' with { type:'json' };
import { parseNativeProjectReplay } from '../../studio/workspace/native-replay-admission.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';
const baseline=process.argv.includes('--baseline'),limit=1048576;
const contractPath='docs/design/R17-REPLAY-ERROR-CONTRACT-v1.json',contract=readJson<{cases:string[]}>(contractPath);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h);
const base=resolve('artifacts/engine-functional/r17-replay-error-return');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const player=resolve('artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/current-release-player.exe');
const recipe={version:'native-project-replay/1',seed:1701,ticks:4,inputs:[]};
const projects=[{id:'many-schema-errors',value:{...recipe,inputs:Array.from({length:4096},()=>({}))}},{id:'one-large-schema-parameter',value:{...recipe,['x'.repeat(limit+100)]:true}}].map(spec=>{const root=join(out,spec.id);cpSync(seed.root,root,{recursive:true});const path=join(root,'replays/smoke.input.json');writeFileSync(path,JSON.stringify(spec.value));assert(Buffer.byteLength(readFileSync(path))<4*limit);return{...spec,root,path};});
const options=(root:string)=>({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const byteLength=(value:unknown)=>Buffer.byteLength(JSON.stringify(value));
const capture=(value:unknown)=>{try{parseNativeProjectReplay(value);throw Error('Unexpected valid replay');}catch(error){return{ok:false,...commandError(error)};}};
const artifacts:string[]=[],observations:unknown[]=[];
const cases:EngineCase[]=projects.map(project=>({id:project.id,async run(){
  const registry=new StudioCommandRegistry(options(project.root),'memory');const before=workspaceFingerprint(project.root);
  const client=nativeMcpClient(project.root,undefined,process.execPath,{command:process.execPath,args:[resolve('studio/server/engine-mcp-server.ts'),'--project',project.root],env:{AIGAME_STUDIO_GAME_RUNTIME:player,AIGAME_STUDIO_UI_FONT:options(project.root).uiFontPath}});
  const results=[];
  try{
    results.push({entry:'parser',value:capture(project.value)});
    try{await registry.executeAsync('runtime.run_replay',{replay:'replays/smoke.input.json'});throw Error('Unexpected admitted replay');}catch(error){results.push({entry:'registry',value:{ok:false,...commandError(error)}});}
    results.push({entry:'mcp',value:await client.call<{ok:boolean;code:string;message:string;details?:unknown}>('replay.run',{replay:'replays/smoke.input.json'},true)});
    const path=join(out,project.id+'-errors.json');writeFileSync(path,JSON.stringify(results,null,2));artifacts.push(path);
    const rows=results.map(r=>({entry:r.entry,bytes:byteLength(r.value),code:r.value.code,detailsStatus:(r.value.details as {diagnosticsStatus?:string})?.diagnosticsStatus}));observations.push({id:project.id,rows});
    assert.equal(workspaceFingerprint(project.root),before);
    for(const row of results){assert.equal(row.value.ok,false);assert.equal(row.value.code,'NATIVE_REPLAY_DEFINITION_INVALID');assert(byteLength(row.value)<=limit,`${row.entry}: ${byteLength(row.value)}`);assert.equal((row.value.details as {diagnosticsStatus:string}).diagnosticsStatus,'OMITTED_OVER_BUDGET');assert.equal((row.value.details as {maxErrorBytes:number}).maxErrorBytes,limit);}
    assert.deepEqual(results[1]!.value,results[0]!.value);assert.deepEqual(results[2]!.value,results[0]!.value);
    return{entries:3,sourceBytes:Buffer.byteLength(readFileSync(project.path)),returnedBytes:rows.map(r=>r.bytes),sourceWrites:0};
  }finally{registry.dispose();await client.close();}
}}));
cases.push({id:'ordinary-schema-error-parity-and-isolation',run(){
  const invalid={...recipe,inputs:[{tick:'wrong',action:'bad',phase:'wrong',value:{}}]};
  const validate=new Ajv({strict:false,allErrors:true}).compile(schema);assert.equal(validate(invalid),false);const expected=structuredClone(validate.errors);
  const first=capture(invalid);assert.equal(first.code,'NATIVE_REPLAY_DEFINITION_INVALID');assert.equal(first.message,'Expected bounded native-project-replay/1; legacy replay definitions require explicit migration.');assert.deepEqual((first.details as {errors:unknown}).errors,expected);
  const before=structuredClone(first);capture({});assert.deepEqual(first,before);
  const admitted=parseNativeProjectReplay(recipe);assert.deepEqual(admitted,recipe);admitted.inputs.push({tick:0,action:'input:neutral',phase:'value',value:1});assert.equal(recipe.inputs.length,0);
  return{diagnostics:expected!.length,exactSchemaParity:true,detachedErrors:true,detachedValidDefinition:true};
}});
const recoveryRoot=join(out,'recovery');cpSync(seed.root,recoveryRoot,{recursive:true});const recoveryPath=join(recoveryRoot,'replays/smoke.input.json');writeFileSync(recoveryPath,JSON.stringify(recipe));
cases.push({id:'native-replay-after-invalid-admission',async run(){
  const original=readFileSync(recoveryPath),registry=new StudioCommandRegistry(options(recoveryRoot),'memory');const before=workspaceFingerprint(recoveryRoot);
  type Result={status:string;passed:boolean;comparison:string;tick:number;hashes:{sha256:string}[];reportId:string};
  try{
    writeFileSync(recoveryPath,JSON.stringify(projects[0]!.value));await assert.rejects(registry.executeAsync('runtime.run_replay',{replay:'replays/smoke.input.json'}),{code:'NATIVE_REPLAY_DEFINITION_INVALID'});
    writeFileSync(recoveryPath,original);const first=(await registry.executeAsync('runtime.run_replay',{replay:'replays/smoke.input.json'})).data as Result;assert.equal(first.status,'completed');assert.equal(first.passed,false);assert.equal(first.comparison,'NOT_RUN');assert.equal(first.tick,4);
    writeFileSync(recoveryPath,JSON.stringify({...recipe,expectedHashes:first.hashes.map(h=>h.sha256)}));const second=(await registry.executeAsync('runtime.run_replay',{replay:'replays/smoke.input.json'})).data as Result;assert.equal(second.passed,true);assert.equal(second.comparison,'CHECKED');assert.deepEqual(second.hashes.map(h=>h.sha256),first.hashes.map(h=>h.sha256));
    const path=join(out,'actual-recovery-replays.json');writeFileSync(path,JSON.stringify({first,second},null,2));artifacts.push(path);assert(byteLength(first)<=limit&&byteLength(second)<=limit);return{nativeRuns:2,ticks:8,comparedHashes:4,noFalsePassWithoutOracle:true};
  }finally{writeFileSync(recoveryPath,original);assert.equal(workspaceFingerprint(recoveryRoot),before);registry.dispose();}
}});
assert.deepEqual(cases.map(c=>c.id),contract.cases);
const deps=await build({entryPoints:[process.argv[1]!,'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({actorsStarted:0,baseline,maxErrorBytes:limit,cases:cases.map(c=>c.id),formalAdmission:false,qualification:'NOT_RUN'},null,2));
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-replay-error-return',baseline?'BASELINE':'ACTUAL_REPLAY_ERROR_RETURN_ADMISSION',cases,[process.argv[1]!,contractPath,fixturePath,preactor,player,'target/debug/game-runtime.exe','target/debug/kernelctl.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf','node_modules/typescript/lib/typescript.js','node_modules/ajv/package.json','node_modules/ajv/dist/ajv.js','package-lock.json',...Object.keys(createRequire(import.meta.url).cache).filter(p=>p.includes('node_modules')),...projects.map(p=>p.path),recoveryPath,...Object.keys(deps.metafile!.inputs),...[...projects.map(p=>p.root),recoveryRoot].flatMap(root=>Object.keys(seed.sourceHashes).map(p=>join(root,p)))],()=>{const path=join(out,'observations.json');writeFileSync(path,JSON.stringify({observations,formalAdmission:false,qualification:'NOT_RUN'},null,2));return[...artifacts,path];});
