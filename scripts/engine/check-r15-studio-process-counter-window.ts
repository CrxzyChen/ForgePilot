import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';

const originalFixture='scripts/fixtures/controller-live-viewport-capture.ts',originalChecker='scripts/engine/check-r15-controller-live-studio-window.ts';
const baselinePath='artifacts/engine-functional/R15/studio-same-host-cycles-before/run-8FUYhd/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8'));
assert.equal(hashFile(originalFixture),baseline.hashes[originalFixture]);
mkdirSync('artifacts/engine-functional/r15-studio-process-counter-window',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-studio-process-counter-window/run-')),files:string[]=[];
function rebase(body:string,source:string){return body.replace(/from\s*(['"])(\.\.?\/[^'"]+)\1/g,(_m,_q,p:string)=>'from '+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));}
const before=readFileSync(originalFixture,'utf8'),needle='const os=await observeWindowProcesses(identities);',replacement='const os=await observeWindowProcesses(identities,false);';assert.equal(before.split(needle).length,2);
const helper=join(out,'process-only-fixture.ts');writeFileSync(helper,rebase(before.replace(needle,replacement),originalFixture));assert.equal(readFileSync(helper,'utf8').replace(replacement,needle),rebase(before,originalFixture));files.push(helper);
const checker=join(out,'process-only-window.ts'),original=readFileSync(originalChecker,'utf8'),importNeedle="from '../fixtures/controller-live-viewport-capture.ts'";assert.equal(original.split(importNeedle).length,2);
const generated=rebase(original.replace(importNeedle,'from '+JSON.stringify(pathToFileURL(helper).href)),originalChecker).replaceAll('controller-live-studio-window','controller-process-only-studio-window').replaceAll('scripts/engine/check-r15-controller-process-only-studio-window.ts',originalChecker).replace('ACTUAL_LIVE_NORMAL_RUNTIME_PUBLICATION_VIEWPORT_WHOLE_GROUP_DIAGNOSTIC_PARENT_PENDING','ACTUAL_LIVE_NORMAL_RUNTIME_PUBLICATION_VIEWPORT_PROCESS_COUNTER_ONLY_DRIVER_NOT_RUN_PARENT_PENDING');
writeFileSync(checker,generated);files.push(checker);
// The nested checker runs a real renderer and registry, beyond runtime-only
// dependencies. Bind that entire graph before measuring, not just its receipt.
const deps=await build({entryPoints:[originalChecker,'studio/electron/renderer/EngineViewport.tsx',
 'studio/workspace/runtime-publication-subscription.ts','studio/workspace/studio-command-registry.ts',
 'studio/electron/model-import-preview-requests.ts','studio/electron/native-image-resource.ts',
 'studio/model/model-import-preview-worker.ts','studio/workspace/runtime-session-worker.ts',
 'scripts/engine/window-process-observation.ts'],bundle:true,platform:'node',format:'esm',packages:'external',
 write:false,outdir:'unused-process-counter-deps',metafile:true,logLevel:'silent'});
const inputs=['scripts/engine/check-r15-studio-process-counter-window.ts',originalFixture,originalChecker,
 ...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'scripts/engine/window-process-observation.ts',
 'docs/design/R15-STUDIO-PROCESS-COUNTER-BRACKET-ADDENDUM.json',
 'docs/design/R15-STUDIO-PROCESS-SOURCE-CLOSURE-ADDENDUM.json',
 'docs/design/R15-STUDIO-LIVE-WINDOW-MEASUREMENT-CONTRACT.json','docs/design/R15-STUDIO-LIVE-WINDOW-ENTRY-ADDENDUM.json',
 'docs/design/R15-RENDER-ANIMATION-CONTRACT.json','target/release/game-runtime.exe','target/release/ai-game-player.exe',
 'target/debug/kernelctl.exe',baselinePath,helper,checker];
const inputSet=new Set(inputs.map(p=>resolve(p)));
await runEngineGate('R15','r15-render-animation/1','studio-process-counter-window','QUALIFICATION_THREE_ORIGINAL_FULL_LIVE_CPU_RSS_CLOSE_RUNS_PROCESS_ONLY_CONSERVATIVE_BRACKETS',[
 {id:'three-original-full-parent-runs-runtime-cpu-brackets-and-frame-rss-warm-close-budgets-must-pass',run(){
  const run=spawnSync(process.execPath,[checker],{encoding:'utf8',windowsHide:true,timeout:360000,maxBuffer:4*1024*1024}),processPath=join(out,'process.json');writeFileSync(processPath,JSON.stringify({exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr}));files.push(processPath);assert(!run.error);assert.equal(run.status,0,run.stdout+run.stderr);
  const match=/; (.+)[\r\n]*$/.exec(run.stdout);assert(match,run.stdout);const path=join(match[1]!.trim(),'result.json'),report=JSON.parse(readFileSync(path,'utf8'));files.push(path);assert.equal(report.status,'PASS');assert.deepEqual(report.skips,[]);assert.deepEqual(report.changedInputs,[]);for(const[p,h]of Object.entries(report.artifactHashes))assert.equal(hashFile(p),h);files.push(...Object.keys(report.artifactHashes));
  for(const[p,h]of Object.entries(report.hashes)){
   assert(inputSet.has(resolve(p)),'Nested source missing from outer receipt: '+p);
   assert.equal(hashFile(p),h,'Stale nested source: '+p);
  }
  const measurements=report.cases[0].details.measurements;assert.equal(measurements.length,3);
  for(const row of measurements){const raw=JSON.parse(readFileSync(row.raw,'utf8'));assert(raw.observations.every((o:{os:{driver:{status:string;rows:unknown[]}}})=>o.os.driver.status==='NOT_RUN'&&o.os.driver.rows.length===0));for(const field of ['completeFrameBudget','runtimeCpuBudget','rssBudget','warmGrowthBudget','closeBudget'])assert.equal(row[field],'PASS',JSON.stringify({repetition:row.repetition,field,value:row[field],runtimeCpuInterval:row.runtimeCpuInterval}));}
  assert.equal(hashFile(originalFixture),baseline.hashes[originalFixture]);return{measurements,nestedReport:path,originalFixtureUnchanged:true,originalAssertions:'UNCHANGED',driverAllocation:'NOT_RUN',formalP83_02:'NOT_RUN'};
 }}
],inputs,()=>files);
