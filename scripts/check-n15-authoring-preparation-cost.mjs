import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {authoringCapacityWorkload} from './n15-authoring-capacity-workload.mjs';
import {startChangeSetPreviewWorker} from '../studio/workspace/changesets/preview-executor.ts';
import {PREVIEW_WORKER_COST_VERSION} from '../studio/contracts/preview-worker-cost.ts';
const [rootArg,outArg]=process.argv.slice(2);assert(rootArg&&outArg);const root=resolve(rootArg),out=resolve(outArg),suffix=process.platform==='win32'?'.exe':'';
const input={kind:'changeset-preview',requestId:'n15-capacity-cost',projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl'+suffix),inspectorExecutable:resolve('target/debug/ai-game-player'+suffix),proposal:{...authoringCapacityWorkload(root),capacity:'changeset-capacity/2',reviewProtocol:'changeset-review/2'}};
const start=performance.now(),task=startChangeSetPreviewWorker(input,{costObservation:PREVIEW_WORKER_COST_VERSION,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
try{const result=await task.result;await task.closed;assert.equal(result.proposal.files.length,32);assert.equal(result.proposal.operations.length,64);const workerCost=await task.workerCost;const report={status:'PASS_PREPARATION_OBSERVATION_NOT_PERFORMANCE_QUALIFICATION',elapsedMs:performance.now()-start,workerCost,operations:64,sourceFiles:32,parentPeakRssKiB:process.resourceUsage().maxRSS,closed:true,fullCharacterParts:9,clips:4,sceneCopies:8,sharedAssets:true,scope:'Same full-character source referenced by eight room copies; this is not simultaneous 33-controller-actor runtime qualification.'};writeFileSync(join(out,'preparation-cost.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}finally{await task.closed;}
