import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson} from './evidence.ts';

// Capture one bounded ordinary installed-decoder journey for an in-process
// stage diagnostic. This is not frame, input, memory or delivery qualification.
const base=resolve('artifacts/engine-functional/r18-native-pose-stages');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'capture-')),root=join(out,'project');
const releasePath=resolve('artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json');
const release=readJson(releasePath),bindings={};
const bind=(p,h=hashFile(p))=>{assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;};
const journeyPath=resolve('artifacts/engine-functional/r18-workbench-journey/run-N8MdEF/observations.json');
bind(journeyPath,'0757b362848bd18b79af76f84e78c85bf84dc22b3962a0a658bca7cf6398e233');
const seed=readJson(journeyPath).find(r=>r.id==='mixed');assert.equal(seed.status,'PASS');
for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);bind(from,h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);bind(to,h);}
for(const[p,h]of Object.entries(release.sourceHashes))bind(p,h);
for(const e of release.executables)bind(e.path,e.sha256);
bind(releasePath,'c65ad48b3c2312d1b27b9511fbbbcf23a9e579e8163b9ebe60cf726527566fc3');
const runtime=release.executables.find(e=>e.name==='game-runtime').path,player=release.executables.find(e=>e.name==='ai-game-player').path;
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
for(const p of[...Object.keys(deps.metafile.inputs),process.execPath])bind(p);
const contract={identity:'r18-native-pose-stages/1',status:'FROZEN_BEFORE_EXECUTION',originalCases:['P91-01-C3','P91-02-C1','P91-02-C3'],missingAssertion:'Separate committed pose calculation from lossless wire packing/compression/serialization before choosing a further native optimization.',stop:'One144Tick capture; three in-process replays with24warm/120measured ticks each. Require all145 complete wire values per replay to equal the ordinary executable. No duration/RSS rerun.',scope:'Diagnostic only; direct library timing excludes stdio, JSON request admission, host scheduling and renderer work. Duplicate encoder oracle is outside stage measurements.',releasePath,runtime,player,bindings,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'contract.json'),JSON.stringify(contract,null,2)+'\n');
const backend={imageInspectorExecutable:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const command=prepareNativeProjectDefinition(root,undefined,backend).command;
const fields=['audio','animation','navigation','physics','physics_prefabs','engine_write_policy','persistence','spatial','object_states','op','input_actions','project_revision','registry','objects','components','modules','systems'];
const program={...Object.fromEntries(fields.filter(k=>command[k]!==undefined).map(k=>[k,command[k]])),seed:1801};
writeFileSync(join(out,'program.json'),JSON.stringify(program));
const client=new NativeRuntimeClient({projectRoot:root,executable:runtime}),request=client.requestDecoded.bind(client),rows=[];
client.requestDecoded=async(command,decode,installed)=>{
 assert.equal(command.op,'observe_animation_poses');assert.equal(installed.command.delivery,'native-animation-pose-deflate-f64/1');assert(rows.length<145);
 let wire;const result=await request(command,decode,{...installed,decode(value){wire=structuredClone(value);return installed.decode(value);}});
 assert(wire);rows.push({request:structuredClone(command.request),wire});return result;
};
let host,closed=false;
try{host=await NativeProjectSession.open(root,runtime,{client,render:true,observe:false,seed:1801,compilerBackend:backend});
 for(let tick=1;tick<=144;tick++){const reply=await host.advance([[]]);assert.equal(reply.failure,null);assert.equal(reply.next_tick,tick);}
 assert.equal(rows.length,145);assert(rows.every((r,i)=>r.request.expected_tick===i&&r.request.actors.length===32));
}finally{await(host?.close()??client.dispose());closed=true;writeFileSync(join(out,'observations.json'),JSON.stringify(rows));}
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
for(const p of['program.json','observations.json'])bind(join(out,p));
writeFileSync(join(out,'capture.json'),JSON.stringify({...contract,status:'CAPTURED_ORDINARY_WIRE',closed,rows:rows.length,bindings},null,2)+'\n');
console.log(JSON.stringify({out,rows:rows.length,closed}));
