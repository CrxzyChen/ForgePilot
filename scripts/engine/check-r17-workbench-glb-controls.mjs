import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { extractChangeSetModelImages, buildChangeSetModelGeometry } from '../../studio/workspace/changesets/resource-model-review.ts';
import { startChangeSetResourceModelImagesWorker, startChangeSetResourceModelGeometryWorker } from '../../studio/workspace/changesets/preview-executor.ts';
import { inspectBinaryReview } from '../../studio/workspace/binary-review-inspection.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { previewScratchNames } from '../r9/scratch-inventory.mjs';
import { texturedReviewGlb, packReviewGlb } from './r17-glb-review-fixtures.mjs';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath=process.argv[2];assert(fixturePath);
const fixture=readJson(fixturePath);
for(const [path,hash] of Object.entries(fixture.fixtureSources))assert.equal(hashFile(path),hash,path);
const parent=resolve('artifacts/engine-functional/r17-workbench-glb-controls');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'run-')),root=join(out,'project'),temporary=join(out,'temporary');cpSync(fixture.root,root,{recursive:true});mkdirSync(temporary);
process.env.TMP=process.env.TEMP=process.env.TMPDIR=temporary;process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const kernelCliPath=join(fixture.appRoot,'target/debug/kernelctl.exe'),player=join(fixture.appRoot,'target/debug/ai-game-player.exe');
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath,playerExecutablePath:player}),changes=new StudioChangeSetService({projectRoot:root,kernelCliPath,registry});
const spec=fixture.prepared[0],review={id:spec.id,proposalHash:spec.proposalHash,path:spec.path};
const beforeState=changes.read(spec.id),fingerprint=workspaceFingerprint(root);
const bytes={...review,...Object.fromEntries(['before','after'].map(side=>{const page=changes.readCompleteReviewBytes({...review,side});return [side,{side,fileHash:page.fileHash,bytes:page.bytes}];}))};
const extracted=extractChangeSetModelImages(bytes),evidence={before:[],after:[]};
for(const side of ['before','after'])for(const image of extracted[side].images)evidence[side].push(await inspectBinaryReview('embedded.png',Buffer.from(image.bytes),player,new AbortController().signal));
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try {
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-workbench-glb-controls','EXACT_TEXTURED_PAIR_GEOMETRY_IMAGE_EVIDENCE_AND_WORKER_CANCELLATION',[
  {id:'actual-native-and-worker-textured-before-after',async run(){
    const result=await registry.readChangeSetResourceModelReview(review);
    assert.equal(result.before.fileHash,spec.beforeHash);assert.equal(result.after.fileHash,spec.hash);
    for(const side of ['before','after']){
      const model=result[side].model;assert(model);assert.equal(model.draw.geometry.meshes.length,2);assert.equal(model.draw.geometry.triangleCount,4);
      assert.deepEqual(model.images.map(image=>image.sha256).sort((a,b)=>a.localeCompare(b)),[...fixture.expected[side+'ImageHashes']].sort((a,b)=>a.localeCompare(b)));
      for(const image of model.images)assert.equal(sha(image.bytes),image.sha256);
      const material=model.draw.geometry.materials[0];assert.deepEqual(material.pbr,{metallic:0.2,roughness:0.8});
      for(const key of ['baseColorTexture','normalTexture','metallicRoughnessTexture','occlusionTexture','emissiveTexture'])assert(material[key],key);
      assert(model.draw.geometry.meshes.every(mesh=>mesh.tangents?.length===mesh.positions.length/3*4));
    }
    assert.notDeepEqual(result.before.model.draw.geometry.bounds,result.after.model.draw.geometry.bounds);
    return {exactSides:2,partsPerSide:2,trianglesPerSide:4,embeddedImagesPerSide:5,materialChannelsPreserved:5,transformsDiffer:true};
  }},
  {id:'strict-input-stale-and-retired-owner',async run(){
    await assert.rejects(registry.readChangeSetResourceModelReview({...review,proposalHash:'0'.repeat(64)}),{code:'CHANGESET_REVIEW_STALE'});
    await assert.rejects(registry.readChangeSetResourceModelReview({...review,bytes:new Uint8Array()}),{code:'CHANGESET_ARGUMENT_INVALID'});
    await assert.rejects(registry.readChangeSetResourceModelReview({...review,path:'not-in-proposal.glb'}),{code:'CHANGESET_REVIEW_FILE_NOT_FOUND'});
    await assert.rejects(registry.readChangeSetResourceModelReview({...review,path:'not.glb.png'}),{code:'CHANGESET_REVIEW_BINARY'});
    const retired=new StudioCommandRegistry({projectRoot:root,kernelCliPath,playerExecutablePath:player});retired.dispose();await assert.rejects(retired.readChangeSetResourceModelReview(review),{name:'AbortError'});
    return {extraInputRejected:true,staleRejected:true,pathRejected:true,retiredRejected:true};
  }},
  {id:'missing-mismatched-and-corrupt-image-evidence',run(){
    assert.throws(()=>buildChangeSetModelGeometry(bytes,{before:[],after:[]}),/image evidence/);
    const wrong=structuredClone(evidence);wrong.before[0].sha256='0'.repeat(64);assert.throws(()=>buildChangeSetModelGeometry(bytes,wrong),/image evidence/);
    const invalid=structuredClone(evidence);invalid.before[0].width=0;assert.throws(()=>buildChangeSetModelGeometry(bytes,invalid),/贴图检查器/);
    const corrupt=structuredClone(bytes);corrupt.after.bytes[0]^=1;assert.throws(()=>extractChangeSetModelImages(corrupt),{code:'CHANGESET_REVIEW_STALE'});
    return {rejected:4};
  }},
  {id:'external-dependency-and-unsupported-material-stay-rejected',run(){
    const fixture=texturedReviewGlb(),document=structuredClone(fixture.document);document.images[0]={uri:'missing.png'};
    const external=packReviewGlb(document,fixture.binary),selected={...bytes,after:{side:'after',fileHash:sha(external),bytes:external}};
    assert.throws(()=>extractChangeSetModelImages(selected),/Missing authorized dependency/);
    const unsupported=structuredClone(fixture.document);unsupported.materials[0].extensions={KHR_materials_unlit:{}};
    const buffer=packReviewGlb(unsupported,fixture.binary);assert.throws(()=>buildChangeSetModelGeometry({...bytes,before:{side:'before',fileHash:sha(buffer),bytes:buffer}},evidence),/supported static preview/);
    return {externalRejected:true,unsupportedRejectedWithoutSimplification:true};
  }},
  ...['images','geometry'].map(phase=>({id:`cancel-${phase}-worker-after-start`,async run(){
    const scratch=previewScratchNames(tmpdir()),abort=new AbortController();let started=false;
    const common={requestId:'model-cancel-'+phase,projectRoot:root,kernelCliPath,inspectorExecutable:player,review};
    const options={signal:abort.signal,onProgress(){started=true;abort.abort();}};
    const task=phase==='images'?startChangeSetResourceModelImagesWorker({...common,kind:'changeset-resource-model-images'},options):startChangeSetResourceModelGeometryWorker({...common,kind:'changeset-resource-model-geometry',evidence},options);
    await assert.rejects(task.result,{code:'CHANGESET_PREVIEW_CANCELLED'});await task.closed;assert(started);assert.deepEqual(previewScratchNames(tmpdir()),scratch);
    return {started:true,closed:true,scratchRestored:true};
  }})),
  {id:'read-only-source-and-approval-preserved',run(){assert.equal(workspaceFingerprint(root),fingerprint);assert.deepEqual(changes.read(spec.id),beforeState);return {sourceUnchanged:true,approvalUnchanged:true};}},
],[process.argv[1],fixturePath,kernelCliPath,player,process.execPath,'package-lock.json','docs/design/R17-WORKBENCH-GLB-REVIEW-CONTRACT-v1.json',...Object.keys(deps.metafile.inputs)],()=>[]);
}finally{registry.dispose();}
