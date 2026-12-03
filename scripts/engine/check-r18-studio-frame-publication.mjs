import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {NativeStudioRuntime} from '../../studio/workspace/runtime-control-service.ts';
import {NativeSessionHost} from '../../studio/workspace/session-host-service.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import Ajv2020 from 'ajv/dist/2020.js';
import {RuntimePublicationEncoder} from '../../studio/workspace/native-runtime-publication.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const contract='docs/testing/R18-STUDIO-FRAME-COMMIT-ASSOCIATION-v1.json';
const schemaPath='schemas/studio-commit-observation.schema.json';
const validate=new Ajv2020().compile(readJson(schemaPath));
const binding='artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json';
const binary=readJson(binding).executables.find(e=>e.name==='game-runtime');assert.equal(hashFile(binary.path),binary.sha256);
const base=resolve('artifacts/engine-functional/r18-studio-frame-publication');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-'));
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'studio'),engineVersion:'test'});
const project=manager.createProject({parentDirectory:out,directoryName:'project',name:'Frame commit association',preset:'empty-2d',initializeGit:false});
cpSync('fixtures/r10/native-render-2d',project.root,{recursive:true});
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const artifacts=[];const put=(name,d)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(d,null,2)+'\n');artifacts.push(p);return p;};
await runEngineGate('R18','r18-engine-qualification/1','studio-frame-publication',process.argv.includes('--baseline')?'BASELINE':'ORDINARY_CONTROL_PUBLICATION_NOT_PRESENTATION_QUALIFICATION',[{id:'ordinary-runtime-commit-publication-and-final-retirement',async run(){
  const finals=[],snapshots=[],summaries=[],publications=[];
  const encoder=new RuntimePublicationEncoder('immutable-transport');
  const runtime=new NativeStudioRuntime(project.root,binary.path,()=>{},undefined,undefined,undefined,{version:'studio-commit-collection/1',retired:report=>finals.push(report)});
  try {
    const capture=()=>{const summary=runtime.summary();snapshots.push(summary.renderSnapshot);summaries.push(summary);publications.push(encoder.encode(summary));};
    await runtime.execute('runtime.start',{ticks:1,continuous:false});
    capture();
    for(let i=0;i<3;i++){const s=runtime.summary();await runtime.execute('runtime.advance_ticks',{sessionId:s.sessionId,generation:s.generation,expectedTick:s.tick,ticks:2});capture();}
    assert.deepEqual(snapshots.map(s=>s.tick),[1,3,5,7]);
    await runtime.stop();
    put('observations',{projectRoot:project.root,snapshots,summaries,publications,finals});
    assert(snapshots.every(s=>s.commitObservation),'MISSING_STUDIO_FRAME_COMMIT_ASSOCIATION:4 actual native render snapshots without worker ledger cuts');
    assert.equal(finals.length,1);assert.equal(finals[0].status,'COMPLETE');assert.equal(finals[0].afterTick,7);
    for(const s of snapshots){const c=s.commitObservation;assert(validate(c),JSON.stringify(validate.errors));assert.equal(c.session,finals[0].session);assert.equal(c.revision,finals[0].revision);assert.equal(c.committedThrough,s.tick);assert.equal(c.status,'OPEN');}
    return {observations:4,commits:7,retired:true,receipt:put('verified',{snapshots,finals})};
  }finally{await runtime.stop();}
}}, {id:'default-off-and-public-selection-refused',async run(){
 const runtime=new NativeStudioRuntime(project.root,binary.path,()=>{});
 try {await assert.rejects(runtime.execute('runtime.start',{collectCommitLedger:true}),{code:'NATIVE_STUDIO_ARGUMENT_UNSUPPORTED'});await runtime.execute('runtime.start',{ticks:1,continuous:false});assert.equal(runtime.summary().renderSnapshot.commitObservation,undefined);await runtime.stop();return {defaultOff:true,publicSelectionRefused:true};}finally{await runtime.stop();}
}}, {id:'invalid-trusted-selection-and-failed-sink',async run(){
 for(const bad of [false,null,{version:'bad',retired(){}},{version:'studio-commit-collection/1'}])assert.throws(()=>new NativeStudioRuntime(project.root,binary.path,()=>{},undefined,undefined,undefined,bad),{code:'NATIVE_COMMIT_COLLECTION_SELECTION'});
 const runtime=new NativeStudioRuntime(project.root,binary.path,()=>{},undefined,undefined,undefined,{version:'studio-commit-collection/1',retired(){throw Error('CONTROLLED_SINK_FAILURE');}});
 try {await runtime.execute('runtime.start',{ticks:1,continuous:false});await runtime.stop();assert.match(runtime.commitCollectionError,/CONTROLLED_SINK_FAILURE/);return {invalidSelections:4,retirementPreserved:true};}finally{await runtime.stop();}
}}, {id:'ordinary-registry-trusted-composition',async run(){
 const finals=[];const registry=new StudioCommandRegistry({projectRoot:project.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:binary.path,nativeCommitCollection:{version:'studio-commit-collection/1',retired:r=>finals.push(r)}},'memory');
 try {await registry.executeAsync('runtime.start',{ticks:1,continuous:false});const snapshot=registry.snapshot().runtime.renderSnapshot;assert(validate(snapshot.commitObservation));await registry.executeAsync('runtime.stop');assert.equal(finals.length,1);assert.equal(finals[0].status,'COMPLETE');return {receipt:put('registry',{snapshot,finals}),trustedComposition:true};}finally{registry.dispose();}
}}, {id:'concurrent-replies-use-observation-order',async run(){
 const host=await NativeSessionHost.open(resolve('fixtures/r10/native-render-2d'),binary.path,{observe:true,render:true,collectCommitLedger:true});
 try {const advancing=host.advanceSummary([[]]);const frontier=await host.commitFrontier();const during=host.renderSnapshot(1,1).commitObservation;await advancing;const after=host.renderSnapshot(1,2).commitObservation;
   put('concurrent',{frontier,during,after});assert.equal(frontier.committedThrough,0,'Did not observe in-flight native advance');assert.equal(after.committedThrough,1);assert(after.cutId>during.cutId,'REPLY_REQUEST_ID_IS_NOT_OBSERVATION_ORDER');return {receipt:put('concurrent-verified',{frontier,during,after})};
 }finally{await host.close('retire-compiler');}
}}].filter(c=>!process.argv.includes('--concurrent-only')||c.id==='concurrent-replies-use-observation-order'),[process.argv[1],contract,schemaPath,binding,binary.path,...Object.keys(deps.metafile.inputs)],()=>artifacts);
console.log(JSON.stringify({raw:out}));
