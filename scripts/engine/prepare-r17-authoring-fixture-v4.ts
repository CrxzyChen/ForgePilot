import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { createR17AuthoringFixture, r17Operations, r17Presets } from './r17-authoring-fixture-v4.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { prepareNativeProjectDefinition } from '../../studio/compiler/native-project-loader.ts';
import { validNativeAudioBindingsV2 } from '../../studio/resource-validation/native-audio-v2.ts';

const base=resolve('artifacts/engine-functional/r17-authoring-fixture-v4');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'prepared-'));
const contractPath='docs/design/R17-AUTHORING-CONTRACT-v1.json', contract=readJson<any>(contractPath);
const seeds=r17Presets.map(p=>createR17AuthoringFixture(join(out,'seeds',p),p));
const inputs=seeds.map(s=>{const shadow=join(out,'resolution',s.preset);cpSync(s.root,shadow,{recursive:true});return{preset:s.preset,cycles:[0,1,2].map(c=>{const operations=r17Operations(shadow,s.preset,c);for(const op of operations)if(op.command==='project.file.write')writeFileSync(join(shadow,String(op.input.path)),String(op.input.content));return{cycle:c+1,operations};})};});
const fixturePath=join(out,'fixture.json');
writeFileSync(fixturePath,JSON.stringify({identity:contract.fixture.id,version:'r17-neutral-authoring-source/4',parameters:contract.fixture,presets:seeds.map(s=>({preset:s.preset,root:s.root,sourceHashes:Object.fromEntries(s.files.map(p=>[relative(s.root,p).replaceAll('\\','/'),hashFile(p)])),sourceBytes:s.files.reduce((n,p)=>n+readFileSync(p).length,0),sourceFiles:s.files.length})),inputs,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const outputs:string[]=[];
const result=await runEngineGate('R17','r17-studio-ai-delivery/1','fixture-v4-admission','BASELINE',seeds.map(s=>({id:'r17-'+s.preset+'-source-admission',run(){
  const m=readJson<any>(join(s.root,'scripts/runtime.json'));assert.equal(m.version,'game-project/10');assert.equal(m.seed,1701);
  assert(validNativeAudioBindingsV2(readJson(join(s.root,'audio/voices.json'))),'Source2 requires a bound listener, including for nonspatial voices');
  assert.equal(inputs.find(p=>p.preset===s.preset)!.cycles.flatMap(c=>c.operations).length,24);
  const d=prepareNativeProjectDefinition(s.root);const p=join(out,s.preset+'-definition.json');writeFileSync(p,JSON.stringify(d.command,null,2)+'\n');outputs.push(p);
  assert.equal(d.command.audio!.voices.length,1);assert.equal(d.command.animation!.bindings.length,1);assert.equal(d.command.physics!.world.dimension,s.preset==='2d'?'2d':'3d');
  return{preset:s.preset,manifest:m.version,scene:d.scenePath,components:d.command.components.length,audio:d.command.audio!.version,animation:d.command.animation!.bindings.length,scope:'COMPILER_SOURCE_ADMISSION_ONLY_NOT_RUNTIME_HOST_DELIVERY'};
}})),[process.argv[1]!,contractPath,fixturePath,...Object.keys(deps.metafile!.inputs),...seeds.flatMap(s=>s.files),'target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf'],()=>[fixturePath,...outputs]);
const receipt={identity:'r17-fixture-admission/4',status:result.report.status,fixture:fixturePath,report:join(result.output,'result.json'),sourceOnly:true,fullCaseAdmission:false,qualification:'NOT_RUN',priorFailureRecordsPreserved:true};
writeFileSync(join(out,'admission.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({prepared:out,...receipt}));
