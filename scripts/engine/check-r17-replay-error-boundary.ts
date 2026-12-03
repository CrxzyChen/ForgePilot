import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import Ajv from 'ajv';
import schema from '../../schemas/native-project-replay.schema.json' with { type:'json' };
import { parseNativeProjectReplay } from '../../studio/workspace/native-replay-admission.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { nativeMcpClient } from '../r10/native-mcp-client.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';const seed=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h);
const base=resolve('artifacts/engine-functional/r17-replay-error-boundary');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),limit=1048576;
const recipe={version:'native-project-replay/1',seed:1701,ticks:1,inputs:[]};const validate=new Ajv({strict:false,allErrors:true}).compile(schema);
const bytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value));
const expected=(key:string)=>{const input={...recipe,[key]:true};assert.equal(validate(input),false);return{input,error:{ok:false,code:'NATIVE_REPLAY_DEFINITION_INVALID',message:'Expected bounded native-project-replay/1; legacy replay definitions require explicit migration.',details:{errors:structuredClone(validate.errors)}}};};
const fixtures=[{id:'ascii',prefix:'x'},{id:'escaped-utf8',prefix:('中😀\n"\\\ud800').repeat(20000)}].map(spec=>{
  const padding=limit-bytes(expected(spec.prefix).error);assert(padding>0);const key=spec.prefix+'x'.repeat(padding),exact=expected(key),over=expected(key+'x');assert.equal(bytes(exact.error),limit);assert.equal(bytes(over.error),limit+1);
  const root=join(out,spec.id);cpSync(seed.root,root,{recursive:true});for(const[name,value]of [['exact',exact.input],['over',over.input]]as const)writeFileSync(join(root,`replays/${name}.input.json`),JSON.stringify(value));return{...spec,root,exact,over};
});
const deps=await build({entryPoints:[process.argv[1]!,'studio/server/engine-mcp-server.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});const artifacts:string[]=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-replay-error-boundary','ACTUAL_SCHEMA_AND_MCP_ERROR_BOUNDARIES',fixtures.map(f=>({id:f.id,async run(){
  const client=nativeMcpClient(f.root);const outcomes=[];
  try{
    for(const[name,spec]of [['exact',f.exact],['over',f.over]]as const){
      let direct;try{parseNativeProjectReplay(spec.input);throw Error('Unexpected validation success');}catch(error){direct={ok:false,...commandError(error)};}
      const mcp=await client.call<typeof direct>('replay.run',{replay:`replays/${name}.input.json`},true);assert.deepEqual(mcp,direct);
      if(name==='exact'){assert.deepEqual(direct,spec.error);assert.equal(bytes(mcp),limit);}else{assert.equal(direct.code,'NATIVE_REPLAY_DEFINITION_INVALID');assert.equal((direct.details as {diagnosticsStatus:string}).diagnosticsStatus,'OMITTED_OVER_BUDGET');assert(bytes(mcp)<limit);}
      outcomes.push({name,expectedFullBytes:bytes(spec.error),returnedBytes:bytes(mcp),code:mcp.code,detailsStatus:(mcp.details as {diagnosticsStatus?:string}).diagnosticsStatus??'COMPLETE'});
    }
    const path=join(out,f.id+'-observations.json');writeFileSync(path,JSON.stringify(outcomes,null,2));artifacts.push(path);return{entries:4,exactBytes:limit,oneByteOver:limit+1,unicode:f.id==='escaped-utf8'};
  }finally{await client.close();}
}})),[process.argv[1]!,fixturePath,'docs/design/R17-REPLAY-ERROR-CONTRACT-v1.json','node_modules/ajv/package.json','node_modules/ajv/dist/ajv.js',...Object.keys(deps.metafile!.inputs),...fixtures.flatMap(f=>[join(f.root,'replays/exact.input.json'),join(f.root,'replays/over.input.json'),...Object.keys(seed.sourceHashes).map(p=>join(f.root,p))])],()=>artifacts);
