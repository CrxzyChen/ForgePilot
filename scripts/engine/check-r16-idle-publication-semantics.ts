import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import { AssetJobsSession as Product } from '../../studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts';
import type { AssetJobsPorts } from '../../studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts';
import type { StudioAssetJob } from '../../studio/contracts/commands/asset-jobs.ts';
import { candidateSource } from './r16-idle-publication-candidate.ts';
import { runEngineGate } from './evidence.ts';

const base=resolve('artifacts/engine-functional/r16-idle-publication-semantics');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-'));
const modulePath=resolve('studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts');
const baselinePath=process.argv[2];
const baselineSource=readFileSync(baselinePath??modulePath,'utf8');
const candidate=candidateSource(baselineSource);
let Original=Product;
if(baselinePath){
 assert.equal(readFileSync(modulePath,'utf8'),candidate.source,'Adoption must match validated substitution exactly');
 await build({configFile:false,logLevel:'error',plugins:[{name:'preserved-baseline',load(id){if(resolve(id)===modulePath)return baselineSource;}}],
  build:{outDir:join(out,'baseline'),emptyOutDir:true,target:'node22',lib:{entry:modulePath,formats:['es'],fileName:()=> 'session.mjs'}}});
 Original=(await import(pathToFileURL(join(out,'baseline/session.mjs')).href)).AssetJobsSession as typeof Product;
}
writeFileSync(join(out,'candidate.ts'),candidate.source);
let substituted=0;
await build({configFile:false,logLevel:'error',plugins:[{name:'candidate',load(id){if(resolve(id)===modulePath){substituted++;return candidate.source;}}}],
 build:{outDir:join(out,'bundle'),emptyOutDir:true,target:'node22',lib:{entry:modulePath,formats:['es'],fileName:()=> 'session.mjs'}}});
assert.equal(substituted,1);
const bundle=join(out,'bundle/session.mjs');
const Candidate=(await import(pathToFileURL(bundle).href)).AssetJobsSession as typeof Original;
const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
function fixture(Session:typeof Original){
 let jobs:StudioAssetJob[]=[],notifications=0,reads=0;
 const unused=async()=>{throw Error('Unexpected command in publication-only fixture');};
 const ports:AssetJobsPorts={list:async()=>{reads++;return structuredClone(jobs);},providers:async()=>[],readRouting:async()=>null,onRouting:()=>{},preview:async()=>'',commands:{submit:unused,run:unused,retry:unused,cancel:unused,reject:unused,regenerate:unused,reconcile:unused}};
 const session=new Session(ports),disconnect=session.connect();
 session.subscribe(()=>notifications++);
 return {session,disconnect,setJobs:(next:StudioAssetJob[])=>{jobs=next;},counts:()=>({notifications,reads})};
}
const job=(id:string)=>({id,updatedAt:'same',status:'awaitingReview',candidates:[{id:'c',sha256:'hash',mime:'image/png',decision:null}],progress:{message:'first'}} as StudioAssetJob);
const raw:string[]=[];
await runEngineGate('R16','r16-idle-publication-control/1','idle-publication-semantics','UNCHANGED_PUBLICATION_WORK_REDUCTION_NOT_RSS',[
 {id:'baseline-republishes-identical-empty-list-candidate-preserves-polling',async run(){
  const results=[];
  for(const Session of [Original,Candidate]){
   const f=fixture(Session);const initial=f.session.getSnapshot();
   for(let i=0;i<8;i++){const stop=f.session.poll(false,e=>{throw e;});await flush();stop();}
   const result=f.counts();assert.equal(result.reads,8);assert.equal(result.notifications,Session===Original?8:0);
   if(Session===Candidate)assert.equal(f.session.getSnapshot(),initial);
   results.push(result);f.disconnect();
  }return{baseline:results[0],candidate:results[1]};
 }},
 {id:'same-nested-data-keeps-snapshot-but-same-timestamp-content-change-publishes',async run(){
  const f=fixture(Candidate);f.setJobs([job('a')]);await f.session.refresh();const first=f.session.getSnapshot();
  const count=f.counts().notifications;await f.session.refresh();assert.equal(f.session.getSnapshot(),first);assert.equal(f.counts().notifications,count);
  const changed=job('a');changed.progress.message='second';f.setJobs([changed]);await f.session.refresh();
  assert.notEqual(f.session.getSnapshot(),first);assert.equal(f.session.getSnapshot().assetJobs[0].progress.message,'second');
  assert.equal(first.assetJobs[0].progress.message,'first');f.disconnect();
 }},
 {id:'ordering-removal-and-nested-decision-preserved',async run(){
  const f=fixture(Candidate);f.setJobs([job('a'),job('b')]);await f.session.refresh();
  f.setJobs([job('b'),job('a')]);await f.session.refresh();assert.deepEqual(f.session.getSnapshot().assetJobs.map(j=>j.id),['b','a']);
  const changed=job('b');changed.candidates[0].reviewState='rejected';f.setJobs([changed]);await f.session.refresh();
  assert.equal(f.session.getSnapshot().assetJobs.length,1);assert.equal(f.session.getSnapshot().assetJobs[0].candidates[0].reviewState,'rejected');
  f.setJobs([]);await f.session.refresh();assert.deepEqual(f.session.getSnapshot().assetJobs,[]);f.disconnect();
 }},
 {id:'draft-fields-and-conservative-comparison-budget',async run(){
  const f=fixture(Candidate);f.session.updateDraft(d=>({...d,prompt:'edit',parameters:{a:1}}));const saved=f.session.getSnapshot();
  f.session.updateDraft(d=>structuredClone(d));assert.equal(f.session.getSnapshot(),saved);
  f.session.updateDraft(d=>({...d,parameters:{b:1}}));assert.deepEqual(f.session.getSnapshot().assetJobDraft.parameters,{b:1});
  const parameters=Object.fromEntries(Array.from({length:4100},(_,i)=>[String(i),i]));
  f.session.updateDraft(d=>({...d,parameters}));const large=f.session.getSnapshot();
  f.session.updateDraft(d=>structuredClone(d));assert.notEqual(f.session.getSnapshot(),large);assert.deepEqual(f.session.getSnapshot().assetJobDraft.parameters,parameters);f.disconnect();
 }},
 {id:'original-nine-session-regressions-exact-assertions-candidate-bundle',run(){
  const original=readFileSync('scripts/check-r9-asset-jobs-session.ts','utf8');
  let source=original.replace("'../studio/electron/renderer/features/asset-jobs/index.ts'",JSON.stringify(pathToFileURL(bundle).href));
  source=source.replace("'../studio/contracts/commands/asset-jobs.ts'",JSON.stringify(pathToFileURL(resolve('studio/contracts/commands/asset-jobs.ts')).href));
  source=source.replace("  'scripts/check-r9-asset-jobs-session.ts',",`  ${JSON.stringify(bundle)},\n  'scripts/check-r9-asset-jobs-session.ts',`);
  assert.notEqual(source,original);const path=join(out,'original-regressions.ts');writeFileSync(path,source);raw.push(path);
  const result=spawnSync(process.execPath,[path],{encoding:'utf8',windowsHide:true});
  writeFileSync(join(out,'original-regressions-result.json'),JSON.stringify(result,null,2));raw.push(join(out,'original-regressions-result.json'));
  assert.equal(result.status,0,result.stderr);return{stdout:result.stdout,originalAssertionsPreserved:true};
 }},
],[process.argv[1]!,modulePath,...(baselinePath?[baselinePath,join(out,'baseline/session.mjs')]:[]),'scripts/engine/r16-idle-publication-candidate.ts','docs/testing/R16-IDLE-PUBLICATION-CONTROL.json','scripts/check-r9-asset-jobs-session.ts','studio/electron/renderer/features/asset-jobs/asset-panel-requests.ts',bundle],()=>[join(out,'candidate.ts'),bundle,...raw]);
