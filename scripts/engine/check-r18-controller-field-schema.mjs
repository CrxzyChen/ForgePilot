import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {readJson,hashFile} from './evidence.ts';

const baseline=process.argv.includes('--baseline'),frozenArg=process.argv[2],buildArg=process.argv[3];
const base=resolve('artifacts/engine-functional/r18-controller-field-schema');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,baseline?'baseline-':'candidate-'));
const releasePath=resolve(baseline?'artifacts/engine-functional/r18-current-release/prepared-GDRGrJ/build-binding.json':buildArg),release=readJson(releasePath);
const source=resolve('crates/engine-runtime/src/native_execution/animation_clock/controllers.rs');
const profile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);
const seed=readJson(profile.sourceJourney.path).find(r=>r.id==='mixed');assert.equal(seed.status,'PASS');
const root=join(out,'project'),bindings={};
const bind=(p,h=hashFile(p))=>{assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;};
for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);bind(from,h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);bind(to,h);}
for(const e of release.executables)bind(e.path,e.sha256);
const runtime=release.executables.find(e=>e.name==='game-runtime').path,player=release.executables.find(e=>e.name==='ai-game-player').path;
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
for(const p of[...Object.keys(deps.metafile.inputs),source,releasePath,profile.sourceJourney.path,process.execPath])bind(p);
const frozen=baseline?undefined:readJson(frozenArg);
if(baseline){assert.equal(hashFile(source),release.sourceHashes[source]);copyFileSync(source,join(out,'controllers-before.rs'));}
else{bind(frozenArg);assert.equal(hashFile(frozen.source.snapshot),frozen.source.sha256);assert.equal(frozen.identity,'r18-controller-field-schema/1');assert.equal(hashFile(source),release.sourceHashes[source]);}
const contract={identity:'r18-controller-field-schema/1',status:'FROZEN_BEFORE_EXECUTION',originalCases:['P91-01-C3','P91-02-C1','P91-02-C3'],source:{path:source,sha256:hashFile(source),...(baseline?{snapshot:join(out,'controllers-before.rs')}:{baseline:frozen.source})},release:{path:releasePath,sha256:hashFile(releasePath)},runtime,player,bindings,warmupTicks:24,measuredTicks:120,repetitions:3,seed:1801,actors:32,proposedChange:'Build18fixed controller state fields plus at most8 admitted scalar aliases once per ControllerDriver; validate count and every expected key without rebuilding/cloning BTreeSets on each decode. Driver owns bounded immutable schema until source/session retirement. No world borrow API, public protocol or decoder-value change.',required:'All145 pose snapshots per repetition match the frozen original actor values by SHA256; preserve actor counts, committed ticks, failures, recovery, source and normal close. Existing controller/pose/action/deformation/restore tests and exact unknown/missing/alias schema rejection remain required.',scope:'Direct installed Release host, unchanged mixed source, real native pose path and installed deflate decoder. Diagnostic timing only, no window/FPS/frame/input/memory qualification.',qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'contract.json'),JSON.stringify(contract,null,2)+'\n');
const rows=[];let canonical=frozen?.rows[0]?.actorHashes;
for(let repetition=0;repetition<3;repetition++){
 const client=new NativeRuntimeClient({projectRoot:root,executable:runtime}),request=client.requestDecoded.bind(client),poses=[];
 client.requestDecoded=async(command,decode,installed)=>{assert.equal(command.op,'observe_animation_poses');assert.equal(installed.command.delivery,'native-animation-pose-deflate-f64/1');let decoderMs=0;const start=performance.now();const reply=await request(command,decode,{...installed,decode(v){const t=performance.now();try{return installed.decode(v);}finally{decoderMs+=performance.now()-t;}}});poses.push({tick:command.request.expected_tick,totalMs:performance.now()-start,decoderMs});return reply;};
 const row={repetition,status:'RUNNING',poses,advances:[],actorHashes:[],closed:false};rows.push(row);let host;
 function capture(){const actors=host.renderSnapshot(1,host.tick).payload.controller.observation.actors;assert.equal(actors.length,32);row.actorHashes.push(createHash('sha256').update(JSON.stringify(actors)).digest('hex'));}
 try{host=await NativeProjectSession.open(root,runtime,{client,render:true,observe:false,seed:1801,compilerBackend:{imageInspectorExecutable:player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});capture();
  for(let tick=1;tick<=144;tick++){const start=performance.now(),reply=await host.advance([[]]);row.advances.push({tick,totalMs:performance.now()-start});assert.equal(reply.failure,null);assert.equal(reply.next_tick,tick);capture();}
  assert.equal(poses.length,145);if(canonical)assert.deepEqual(row.actorHashes,canonical);else canonical=[...row.actorHashes];row.status='PASS';
 }finally{await(host?.close()??client.dispose());row.closed=true;writeFileSync(join(out,'observations.json'),JSON.stringify({rows,qualification:'NOT_RUN'},null,2)+'\n');}
}
const stats=values=>{const v=values.toSorted((a,b)=>a-b),n=v.length;assert.equal(n,120);return{samples:n,p50Ms:(v[59]+v[60])/2,p95Ms:v[Math.ceil(n*.95)-1],maximumMs:v.at(-1)};};
const summary=rows.map(r=>{const p=r.poses.filter(p=>p.tick>24);return{repetition:r.repetition,pose:stats(p.map(x=>x.totalMs)),decode:stats(p.map(x=>x.decoderMs)),outsideDecoder:stats(p.map(x=>x.totalMs-x.decoderMs)),advance:stats(r.advances.filter(x=>x.tick>24).map(x=>x.totalMs))};});
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const result={...contract,status:baseline?'VERIFIED_BASELINE_NOT_IMPLEMENTATION':'VERIFIED_POSE_PARITY_DIAGNOSTIC_ONLY',rows,summary,normalCloses:3,raw:{path:join(out,'observations.json'),sha256:hashFile(join(out,'observations.json'))}};
const path=join(out,baseline?'frozen.json':'result.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,sha256:hashFile(path),summary}));
