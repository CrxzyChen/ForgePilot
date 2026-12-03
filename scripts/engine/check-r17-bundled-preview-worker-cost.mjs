import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {startPreviewProcess} from '../../studio/runtime-host/adapters/preview-process.ts';
import {PREVIEW_WORKER_COST_VERSION,parsePreviewWorkerCost} from '../../studio/runtime-host/adapters/preview-worker-cost.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
const preparedPath=process.argv[2];assert(preparedPath);const prepared=readJson(preparedPath);
assert.equal(resolve(process.execPath).toLowerCase(),resolve(prepared.runtimeExecutable).toLowerCase(),'Use prepared runtimeExecutable with ELECTRON_RUN_AS_NODE=1.');assert(process.versions.electron);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath),contract='docs/design/R17-PREVIEW-WORKER-COST-v1.json';
const bindings={...prepared.sources,...prepared.copied,...prepared.hashes};for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-preview-worker-cost');const out=mkdtempSync(join(base,'bundled-')),rows=[],raw=join(out,'observations.json'),flush=()=>writeFileSync(raw,JSON.stringify({versions:process.versions,rows},null,2));flush();
const inputs=new Set([process.argv[1],preparedPath,fixturePath,contract,process.execPath,...Object.keys(bindings),'studio/runtime-host/adapters/preview-process.ts','studio/runtime-host/adapters/preview-worker-cost.ts']);
const cases=fixture.presets.map(seed=>({id:seed.preset+'/actual-runtime-default-selected-preview-and-original-error',async run(){
 const root=join(out,seed.preset,'project'),scratch=join(out,seed.preset,'scratch');mkdirSync(scratch,{recursive:true});for(const[p,h]of Object.entries(seed.sourceHashes)){assert.equal(hashFile(join(seed.root,p)),h);inputs.add(join(seed.root,p));const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(seed.root,p),target);}
 const snapshot=()=>Object.fromEntries(r17SourceFiles(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)])),before=snapshot();
 const baseInput={projectRoot:root,previewDirectory:scratch,kernelCliPath:join(prepared.applicationRoot,'target/debug/kernelctl.exe'),inspectorExecutable:join(prepared.applicationRoot,'target/debug/ai-game-player.exe')};
 const options={workerUrl:pathToFileURL(join(prepared.applicationRoot,'dist/electron/changeset-preview-worker/worker.js')),validInput:true,matches:r=>r.kind==='changeset-preview',error:(suffix,message)=>Object.assign(Error(message),{code:'CHANGESET_PREVIEW_'+suffix}),decodeError:r=>r.projectError&&typeof r.projectError.code==='string'?Object.assign(Error(r.projectError.message),r.projectError):undefined};
 const files=[];
 for(const observed of [false,true]){const requestId=seed.preset+'-'+String(observed),task=startPreviewProcess({...baseInput,kind:'changeset-preview',requestId,proposal:{summary:'Neutral bundled worker phases',operations:[fixture.inputs.find(p=>p.preset===seed.preset).cycles[0].operations[7]]}},{...options,...(observed?{costObservation:PREVIEW_WORKER_COST_VERSION}:{})});
 const value=await task.result;await task.closed;assert.equal(value.requestId,requestId);assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);assert.deepEqual(snapshot(),before);const f=value.proposal.files[0];assert.equal(f.beforeText,readFileSync(join(root,f.path),'utf8'));const expected=JSON.parse(f.beforeText);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=.75;assert.deepEqual(JSON.parse(f.afterText),expected);files.push(value.proposal.files);
 const row={preset:seed.preset,observed,kind:'proposal',sourceUnchanged:true,files:value.proposal.files};if(observed)row.cost=parsePreviewWorkerCost(await task.workerCost,requestId,true);else assert(!Object.hasOwn(task,'workerCost'));rows.push(row);assert.deepEqual(readdirSync(scratch),[]);flush();}
 assert.deepEqual(files[0],files[1]);const errors=[];
 for(const observed of [false,true]){const requestId=seed.preset+'-bad-'+String(observed),task=startPreviewProcess({...baseInput,kind:'unsupported',requestId},{...options,...(observed?{costObservation:PREVIEW_WORKER_COST_VERSION}:{})});let error;try{await task.result;assert.fail('Expected original business error');}catch(e){assert.equal(e.code,'CHANGESET_PREVIEW_INPUT');error={code:e.code,message:e.message,details:e.details};}await task.closed;errors.push(error);const row={preset:seed.preset,observed,kind:'original-error',error};if(observed)row.cost=parsePreviewWorkerCost(await task.workerCost,requestId,false);rows.push(row);flush();assert.deepEqual(snapshot(),before);}
 assert.deepEqual(errors[0],errors[1]);return{defaultObservedProposals:2,exactSourceAndProposalParity:true,originalErrors:2,selectedWorkerSnapshots:2};
}}));
// Freeze all fixture files before runEngineGate captures input hashes.
for(const seed of fixture.presets)for(const p of Object.keys(seed.sourceHashes))inputs.add(join(seed.root,p));
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','bundled-preview-worker-cost','ACTUAL_ELECTRON_RUNTIME_PRIVATE_WORKER_NOT_GUI_OR_PERFORMANCE_QUALIFICATION',cases,[...inputs],()=>[raw]);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));
