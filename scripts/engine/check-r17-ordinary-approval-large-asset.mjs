import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {mock} from 'node:test';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {workspaceFingerprint} from '../../studio/workspace/workspace-fingerprint.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {inspectNativeSpriteImage} from '../../studio/compiler/native-sprite-image-inspection.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {previewScratchNames} from '../r9/scratch-inventory.mjs';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const contract='docs/testing/R17-ORDINARY-APPROVAL-CAPACITY-v1.json';
const baselinePath='artifacts/engine-functional/R17/P88-01-large-asset-small-edit/run-OFOu2F/result.json';
const baseline=readJson(baselinePath),preactorPath=Object.keys(baseline.hashes).find(p=>p.endsWith('preactor.json'));
assert.equal(hashFile(preactorPath),baseline.hashes[preactorPath]);
const fixture=readJson(preactorPath);
assert.equal(workspaceFingerprint(fixture.root),fixture.expectedFingerprint);
assert.equal(hashFile(join(fixture.root,fixture.asset)),fixture.assetHash);
assert.equal(statSync(join(fixture.root,fixture.asset)).size,fixture.encodedBytes);
assert(fixture.encodedBytes>=40*1024*1024&&fixture.encodedBytes<=64*1024*1024);
const preparedPath='artifacts/engine-functional/r17-ordinary-approval-isolation/desktop-c0uv3zyo/prepared.json';
const prepared=readJson(preparedPath);assert.equal(prepared.status,'PREPARED_CURRENT_BUILD_NOT_GUI_OR_LATENCY');
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const parent=resolve('artifacts/engine-functional/r17-ordinary-approval-capacity');mkdirSync(parent,{recursive:true});
const out=mkdtempSync(join(parent,'large-asset-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true});
process.env.TMP=process.env.TEMP=process.env.TMPDIR=join(out,'temp');mkdirSync(process.env.TMP);
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const artifacts=[],raw={fixture:preactorPath,prepared:preparedPath,approvals:[],qualification:'NOT_RUN',formalAdmission:false};
const kernel=resolve('target/debug/kernelctl.exe'),inspector=resolve(prepared.applicationRoot,'target/debug/ai-game-player.exe');
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts','studio/workspace/compute-service-host.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','P89-01-ordinary-approval-large-asset','SCOPED_CURRENT_ORDINARY_APPROVAL_CAPACITY',[
 {id:'original-large-asset-small-edit-async-approval-and-addressed-inverse',async run(){
  const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:kernel});
  const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath:kernel,registry,defaultReviewProtocol:'changeset-review/2'});
  const initial=workspaceFingerprint(root),scratchBefore=previewScratchNames(tmpdir()),note=fixture.proposal.operations[0].input.path,beforeText=readFileSync(join(root,note),'utf8');
  const assetUnchanged=()=>assert.equal(hashFile(join(root,fixture.asset)),fixture.assetHash);
  const approve=async proposal=>{
   const before=workspaceFingerprint(root),progress=[];let parents=0,workers=0;
   const originalCreate=registry.createPreviewRegistry.bind(registry),originalPrepare=registry.prepareChangeSetApproval.bind(registry);
   const create=mock.method(registry,'createPreviewRegistry',(...args)=>{parents++;return originalCreate(...args);});
   const prepare=mock.method(registry,'prepareChangeSetApproval',(...args)=>{workers++;return originalPrepare(...args.slice(0,3),{...args[3],onProgress:p=>progress.push(p)});});
   try{
    const result=await changes.approveAsync(proposal.id,undefined,{expectedReviewRevision:changes.openReviewSnapshot(proposal.id).revision});
    assert.equal(result.status,'approved');assert.deepEqual(result.files,proposal.files);assert.equal(workspaceFingerprint(root),before);assetUnchanged();
    assert.equal(parents,0);assert.equal(workers,1);assert.deepEqual(progress,['building']);assert.deepEqual(previewScratchNames(tmpdir()),scratchBefore);
    raw.approvals.push({id:proposal.id,workers,parentPreviewRegistryCreations:parents,progress,sourcePreserved:true});return result;
   }finally{create.mock.restore();prepare.mock.restore();}
  };
  try{
   assert.deepEqual(inspectNativeSpriteImage(readFileSync(join(root,fixture.asset)),fixture.asset,inspector),[4096,2560]);
   assert(prepareNativeProjectDefinition(root,'scripts/runtime.json',{imageInspectorExecutable:inspector}).rendering);
   const proposal=await changes.propose(fixture.proposal);raw.proposal=proposal;
   assert.equal(proposal.files.length,1);assert.equal(proposal.files[0].path,note);assert(Buffer.byteLength(JSON.stringify(proposal))<256*1024);
   assert.equal(workspaceFingerprint(root),initial);await approve(proposal);
   const applied=changes.apply(proposal.id);assert.equal(applied.status,'applied');assert.equal(readFileSync(join(root,note),'utf8'),fixture.proposal.operations[0].input.content);assetUnchanged();
   const inverse=await changes.proposeRollback({id:proposal.id,expectedProposalHash:applied.proposalHash,summary:'Restore original large-asset capacity fixture'});raw.inverse=inverse;
   assert.equal(inverse.files.length,1);assert.equal(inverse.files[0].path,note);assert(Buffer.byteLength(JSON.stringify(inverse))<256*1024);
   await approve(inverse);assert.equal(changes.apply(inverse.id).status,'applied');assert.equal(readFileSync(join(root,note),'utf8'),beforeText);assetUnchanged();
   assert.equal(workspaceFingerprint(root),initial);assert.equal(initial,fixture.expectedFingerprint);assert.deepEqual(previewScratchNames(tmpdir()),scratchBefore);
   return{encodedAssetBytes:fixture.encodedBytes,actualApprovalWorkers:2,parentPreviewRegistryCreationsDuringApproval:0,applications:2,addressedInverseRestored:true,sourceRestored:true,assetUnchanged:true,qualification:'NOT_RUN'};
  }catch(error){raw.error=error.stack;throw error;}finally{registry.dispose();const path=join(out,'journey.json');writeFileSync(path,JSON.stringify(raw,null,2)+'\n');artifacts.push(path);}
 }}
],[process.argv[1],contract,baselinePath,preactorPath,preparedPath,...Object.keys(deps.metafile.inputs),...r17SourceFiles(fixture.root),...new Set([...Object.keys(prepared.sources),...Object.keys(prepared.copied),...Object.keys(prepared.hashes)])],()=>artifacts);
