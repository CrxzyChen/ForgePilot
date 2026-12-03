import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { discoverTaskService } from '../../studio/tasks/index.ts';
import { serveComputeService } from '../../studio/workspace/compute-service.ts';
import { readJson, hashFile } from './evidence.ts';
import { texturedReviewGlb } from './r17-glb-review-fixtures.mjs';

const input = process.argv[2]; assert(input);
const original = readJson(input);
const parent = resolve('artifacts/engine-functional/r17-glb-review-fixture'); mkdirSync(parent,{recursive:true});
const out = mkdtempSync(join(parent,'prepared-')), root = join(out,'project'); cpSync(original.root,root,{recursive:true});
const kernelCliPath = join(original.appRoot,'target/debug/kernelctl.exe'), player = join(original.appRoot,'target/debug/ai-game-player.exe');
let service;
const connection = await discoverTaskService({directory:join(out,'compute'),endpoint:id=>`\\\\.\\pipe\\forgepilot-tasks-${id}`,start:async connection=>{service=await serveComputeService(connection,{worldRuntimePath:join(original.appRoot,'target/debug/game-runtime.exe')});}});
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const registry = new StudioCommandRegistry({projectRoot:root,kernelCliPath,playerExecutablePath:player});
const changes = new StudioChangeSetService({projectRoot:root,kernelCliPath,registry});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try {
  const sources=[texturedReviewGlb(false),texturedReviewGlb(true)], proposals=[];
  for(let index=0;index<sources.length;index++) {
    const sourcePath=join(root,'.aigame/local/asset-candidates',`textured-${index}.glb`);
    mkdirSync(join(root,'.aigame/local/asset-candidates'),{recursive:true});writeFileSync(sourcePath,sources[index].bytes);
    const proposal=await changes.propose({summary:index?'Review exact changed textured model':'Prepare exact original textured model',operations:[{command:'asset.generated.import',input:{sourcePath,expectedSha256:sha(sources[index].bytes),outputName:'textured-review.glb',provenance:{providerId:'owned-fixture',modelId:'independent-gltf',jobId:'fixture',candidateId:String(index),reviewDecisionId:'fixture-only',promptSha256:sha('fixture'),parametersSha256:sha('fixture'),reviewedAt:'2026-10-12T00:00:00Z',reviewedBy:'configured-policy',license:'owned-fixture',restrictions:['No human review claimed']}}}]});
    for(const side of ['before','after'])changes.readCompleteReviewBytes({id:proposal.id,proposalHash:proposal.proposalHash,path:'assets/imported/textured-review.glb',side});
    proposals.push(proposal);
    if(index===0){await changes.approveAsync(proposal.id);changes.apply(proposal.id);}
  }
  const proposal=proposals[1], spec={name:'textured-review.glb',kind:'model',id:proposal.id,proposalHash:proposal.proposalHash,path:'assets/imported/textured-review.glb',hash:sha(sources[1].bytes),beforeHash:sha(sources[0].bytes),side:'after'};
  const path=join(out,'config.json');
  writeFileSync(path,JSON.stringify({...original,out,root,prepared:[spec],extraFormats:[],fixtureSources:{[process.argv[1]]:hashFile(process.argv[1]),'scripts/engine/r17-glb-review-fixtures.mjs':hashFile('scripts/engine/r17-glb-review-fixtures.mjs')},expected:{parts:2,triangles:4,images:5,beforeImageHashes:sources[0].images.map(sha),afterImageHashes:sources[1].images.map(sha)}},null,2));
  console.log(JSON.stringify({config:path,id:spec.id,beforeHash:spec.beforeHash,afterHash:spec.hash}));
} finally {registry.dispose();connection.close();await service?.close();}
