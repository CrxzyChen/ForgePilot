import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {Ajv2020} from 'ajv/dist/2020.js';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {rustInputs} from '../r10/architecture-rust-regression.ts';
mkdirSync('artifacts/engine-functional/r15-controller-partition-schema',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-partition-schema/run-')),files:string[]=[],player=resolve('target/debug/ai-game-player.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-partition-schema.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const validate=new Ajv2020({strict:false,allErrors:true}).compile(JSON.parse(readFileSync('schemas/runtime-projection.schema.json','utf8')));
await runEngineGate('R15','r15-render-animation/1','controller-partition-schema','ACTUAL_EXPLICIT_COLD_VERSION_AND_SCHEMA_ADMISSION_COMPONENT',[
 {id:'content2-four384-normal-compiler-runtime-player-real-cold-byte-selection-and-exact-schema-negatives',async run(){
  const f=createControllerProjectFixture(out),base={...f.base,version:'native-controller-morph-base/2'},baseText=JSON.stringify(base,null,2)+'\n',doc=structuredClone(f.document);
  doc.base.hash=controllerSha(baseText);doc.runtimeSource.deformations.morph.baseSourceHash=doc.base.hash;const docText=JSON.stringify(doc,null,2)+'\n';f.put('animations/controller-base.json',baseText);f.put('animations/controllers.json',docText);f.put('scripts/runtime.json',{...f.manifest,animation:{...f.manifest.animation,controllerHash:controllerSha(docText)}});
  const definition=prepareNativeProjectDefinition(f.root);assert.equal(definition.controllerResources!.version,'native-controller-resources/2');assert.equal(definition.controllerResources!.parts.length,4);assert(definition.controllerResources!.parts.every(p=>p.cornerCount===384));
  const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-partition-schema',name:'Explicit four-part2',version:'1'},f.manifest.scene,'functional-r15'),path=join(f.root,'schema-package.json');writeFileSync(path,JSON.stringify(compiled.payload));
  const c=spawnSync(player,['--package',path,'--verify'],{encoding:'utf8',windowsHide:true,timeout:60000}),raw=join(out,'player-process.json');writeFileSync(raw,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(raw);assert(!c.error);assert.equal(c.status,0,c.stdout+c.stderr);assert.equal(JSON.parse(c.stdout).renderer,'wgpu-controller-resident');
  const host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true});let snapshot:any;
  try{assert.equal((await host.advance([[]])).failure,null);snapshot=host.renderSnapshot(1,1)!;assert(validate(snapshot),JSON.stringify(validate.errors));}finally{await host.close();}
  let rejected=0;for(const change of [
   (c:any)=>{c.version='native-controller-resources/unknown'},
   ...[0,2,3,5].map(count=>(c:any)=>{c.parts=Array.from({length:count},(_,i)=>({...c.parts[0],firstCorner:i*384}));}),
   (c:any)=>{c.parts[3].firstCorner=0},(c:any)=>{c.parts[3].cornerCount=1536},(c:any)=>{c.parts[0].cornerCount=1535},
   (c:any)=>{c.parts[0].firstCorner=1},(c:any)=>{c.parts[0].unknown=1}
  ]){const s:any=structuredClone(snapshot);change(s.payload.controller.catalog);assert.equal(validate(s),false,'Malformed partition schema admitted');rejected++;}
  const one:any=structuredClone(snapshot);one.payload.controller.catalog.parts=[{...one.payload.controller.catalog.parts[0],cornerCount:1536,firstCorner:0}];assert.equal(validate(one),true,'Schema2explicit single part unavailable');one.payload.controller.catalog.version='native-controller-resources/1';assert.equal(validate(one),false,'Schema1single part must not silently migrate');rejected++;
  const proof=join(out,'schema.json');writeFileSync(proof,JSON.stringify({snapshot,rejected,scope:'FullRuntimeandPlayer coldadmission ofcontent2four; singlepartschema shape only doesnot establishresource bytes. Actualsinglepart delivery is separatelyverified by controller-partition.'}));files.push(proof,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{raw,proof,actualContentVersion:'base2/resources2',actualParts:4,cornersPerPart:384,runtimeTick:1,strictSchemaRejections:rejected,source1SingleFallback:'REJECTED',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-partition-schema.ts','schemas/runtime-projection.schema.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe','docs/design/R15-CONTROLLER-PARTITION-CONTRACT.json'],()=>files);
