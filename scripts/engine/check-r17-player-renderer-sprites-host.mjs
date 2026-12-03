import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readJson,runEngineGate} from './evidence.ts';
import {validatePlayerRendererSnapshot,validatePlayerRendererSnapshotV2} from '../../studio/contracts/native-player-renderer.ts';
import {decodePlayerControlFrame} from '../../studio/contracts/native-player-control.ts';
const fixturePath=process.argv[2];assert(fixturePath);const fixture=readJson(fixturePath);
const previousPath='artifacts/engine-functional/r17-player-renderer-diagnostics/run-hh3t_zky/result.json',previous=readJson(previousPath);
const dependency=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const failures=[
 ['old-format',d=>d.format='native-player-renderer-resources/1'],
 ['unknown-top-key',d=>d.extra=true],['missing-work',d=>delete d.spriteWork],
 ['unknown-work-key',d=>d.spriteWork.extra=0],['missing-counter',d=>delete d.spriteWork.outputBytes],
 ['odd-allocations',d=>d.spriteWork.bufferAllocations++],['odd-releases',d=>d.spriteWork.bufferReleases++],
 ['over-release',d=>d.spriteWork.bufferReleases=d.spriteWork.bufferAllocations+2],
 ['negative-counter',d=>d.spriteWork.outputBytes=-1],['fractional-counter',d=>d.spriteWork.outputUploads=0.5],
 ['unsafe-counter',d=>d.spriteWork.bufferAllocations=Number.MAX_SAFE_INTEGER+1],
 ['missing-sprite-bytes',d=>delete d.dynamicPayloadBytes.spriteInstances],
 ['incorrect-residency',d=>{d.dynamicPayloadBytes.spriteInstances+=80;d.ownedResourcePayloadBytes+=80;}],
 ['wrong-total',d=>d.ownedResourcePayloadBytes++],['uploads-below-allocations',d=>d.spriteWork.outputUploads=d.spriteWork.bufferAllocations-1],
 ['uploaded-bytes-short',d=>d.spriteWork.outputBytes=0],['uploaded-bytes-impossible',d=>d.spriteWork.outputBytes++],
 ['excess-uploaded-bytes',d=>d.spriteWork.outputBytes+=64],
 ['string-payload',d=>d.dynamicPayloadBytes.spriteInstances='80'],
 ['old-exclusion',d=>d.unaccountedCategories.push('sprite-instance-buffers')],
 ['lost-other-exclusion',d=>d.unaccountedCategories.pop()],
 ['unknown-dynamic-key',d=>d.dynamicPayloadBytes.extra=0],
];
await runEngineGate('R17','r17-studio-ai-delivery/1','player-renderer-sprites-host','SCOPED_SCHEMA_AND_WIRE_VALIDATION',[
 {id:'actual-v2-resources-and-explicit-wire-version',run(){
  for(const c of fixture.cases)for(const d of c.rendererSnapshots){validatePlayerRendererSnapshotV2(d);const wire={protocol:'native-player-control/5',requestId:'renderer:1',owner:c.attached.owner,status:'RENDERER_OBSERVED',data:d,error:null,qualification:'NOT_EVALUATED'};assert.deepEqual(decodePlayerControlFrame(Buffer.from(JSON.stringify(wire)),'native-player-control/5'),wire);assert.throws(()=>decodePlayerControlFrame(Buffer.from(JSON.stringify(wire)),'native-player-control/4'),{code:'PLAYER_CONTROL_PROTOCOL'});assert.throws(()=>validatePlayerRendererSnapshot(d),{code:'PLAYER_CONTROL_PROTOCOL'});}return{samples:4};
 }},
 {id:'invalid-accounting-and-counters-never-enter-host',run(){const source=fixture.cases.find(c=>c.id==='ui-sprite-audio').rendererSnapshots[0];assert(source.spriteWork.bufferAllocations>0);for(const[id,mutate]of failures){const d=structuredClone(source);mutate(d);assert.throws(()=>validatePlayerRendererSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'},id);}return{negativeCases:failures.map(([id])=>id)};}},
 {id:'legacy-data-keeps-original-explicit-exclusion',run(){for(const c of previous.cases)for(const d of c.rendererSnapshots){validatePlayerRendererSnapshot(d);assert.throws(()=>validatePlayerRendererSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});}return{samples:4};}},
 {id:'released-history-and-exact-update-accounting',run(){const d=structuredClone(fixture.cases[0].rendererSnapshots[0]);const old=d.dynamicPayloadBytes.spriteInstances;d.spriteWork={bufferAllocations:2,bufferReleases:2,outputUploads:4,outputBytes:160};d.dynamicPayloadBytes.spriteInstances=0;d.ownedResourcePayloadBytes-=old;validatePlayerRendererSnapshotV2(d);d.spriteWork.outputBytes=112;validatePlayerRendererSnapshotV2(d);d.spriteWork.outputBytes=128;assert.throws(()=>validatePlayerRendererSnapshotV2(d),{code:'PLAYER_CONTROL_PROTOCOL'});return{validReleasedHistories:2,impossibleUpdateRejected:true};}},
],[process.argv[1],fixturePath,previousPath,'docs/design/R17-PLAYER-DIAGNOSTIC-COMMANDS-v6.json',...Object.keys(dependency.metafile.inputs)]);
