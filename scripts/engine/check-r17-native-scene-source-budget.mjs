import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {compileNativePlayerPackage} from '../../studio/compiler/native-player-package.ts';
import {readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const fixturePath='artifacts/r10-architecture/compiler-before/fixtures.json',fixture=readJson(fixturePath)[0],m=fixture.manifest;
const base=resolve('artifacts/engine-functional/r17-native-scene-source-delivery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'budget-')),raw=join(out,'observations.json'),rows=[];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[process.argv[1],fixturePath,'docs/design/R17-NATIVE-SCENE-SOURCE-DELIVERY-v1.json',process.execPath,...Object.keys(deps.metafile.inputs),...walk(fixture.root)];
// Deliberately synthetic post-admission bytes, not an executable project or
// a claim that a 64MiB revision is admitted by the runtime.
const compile=padding=>compileNativePlayerPackage(fixture.root,{id:m.id,name:m.name,version:m.engine.projectFormat},m.entry.scene,m.engine.version,definition=>{if(padding)definition.command.project_revision+=' '.repeat(padding);});
const original=compile(0),reserve=Buffer.byteLength(',"scene_catalog":{}'),limit=67108864;
const originalBytes=Buffer.byteLength(JSON.stringify(original.payload.runtime.native))+reserve;
assert(original.payload.runtime.native.source_index);
const cases=[{id:'combined-native-and-index-exact-budget',run(){
 const result=compile(limit-originalBytes),bytes=Buffer.byteLength(JSON.stringify(result.payload.runtime.native))+reserve;
 assert.equal(bytes,limit);rows.push({bytes,limit,sourceIndexIncluded:true,syntheticRevisionPadding:true,validRuntimeCapacityClaim:false});return{bytes};
}},{id:'combined-native-and-index-one-byte-over',run(){
 assert.throws(()=>compile(limit-originalBytes+1),{code:'NATIVE_SCENE_SOURCE_BUDGET'});
 rows.push({bytes:limit+1,limit,rejected:true,syntheticRevisionPadding:true,validRuntimeCapacityClaim:false});return{rejected:true};
}}];
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','native-scene-source-budget','ISOLATED_COMPILED_BUDGET_ARITHMETIC_ONLY',cases,inputs,()=>{writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');return[raw];});
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,qualification:'NOT_RUN'}));
