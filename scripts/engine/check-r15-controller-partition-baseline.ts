import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {createControllerProjectResourceFixture} from './controller-project-resource-fixture.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-partition-before',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-partition-before/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-partition-baseline.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','controller-partition-before','BASELINE',[
 {id:'same1536total-analytic-topology-single-part-current-full-controller-compiler-rejects-without-basic-fallback',run(){
  const one=createControllerProjectResourceFixture(join(out,'one'),1),four=createControllerProjectResourceFixture(join(out,'four'),4);
  assert.equal(one.source.skins.length,1);assert.equal(four.source.skins.length,4);
  assert.equal(one.source.skins.reduce((n:number,s:any)=>n+s.vertices.length,0),1536);assert.equal(four.source.skins.reduce((n:number,s:any)=>n+s.vertices.length,0),1536);
  assert.equal(one.base.parts.length,1);assert.equal(one.base.parts[0].cornerIds.length,1536);assert.equal(four.base.parts.length,4);
  const installed=createControllerProjectFixture(join(out,'installed-four'));assert.equal(installed.definition.controllerResources!.parts.length,4);
  let error:any;try{createControllerProjectFixture(join(out,'unavailable-one'),1);}catch(e){error=e;}
  assert.equal(error?.code,'NATIVE_CONTROLLER_RESOURCE_INVALID');assert(String(error.message).includes('four morph base parts'));
  files.push(...readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  const path=join(out,'baseline.json');writeFileSync(path,JSON.stringify({singlePart:'FULL_COMPILER_REJECTED',error:{code:error.code,message:error.message},totalCornersPerVariant:1536,fourPart:'ADMITTED'},null,2));files.push(path);
  return{raw:path,totalCornersPerVariant:1536,singlePart:'NOT_IMPLEMENTED_UNAVAILABLE',fourPart:'EXISTING_COMPILER_SCOPE_ONLY',normalOnePartStudio:'UNAVAILABLE',normalOnePartPlayer:'UNAVAILABLE',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-partition-baseline.ts','docs/design/R15-CONTROLLER-PARTITION-CONTRACT.json',...Object.keys(deps.metafile!.inputs)],()=>files);
