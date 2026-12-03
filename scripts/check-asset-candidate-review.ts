/** Isolated real-Studio candidate UI gate. No provider operations or original-project writes. */
import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname,relative,isAbsolute} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import type {StudioAssetJob} from '../studio/contracts/commands/asset-jobs.ts';
type FixtureItem={key:string;jobId:string;candidateId:string;sha256:string;reference?:{path:string;sha256:string}|null;thumbnail:boolean};
type GateConfig={out:string;root:string;appRoot:string;mainEntry:string|null;items:FixtureItem[];sourceBindings:Record<string,string>;fixtureBindings:Record<string,string>;jobsPath:string;jobsSha256:string;scope:string};
const argument=(name:string)=>process.argv.find(v=>v.startsWith(`--${name}=`))?.slice(name.length+3);
const hash=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
const read=<T>(p:string):T=>JSON.parse(readFileSync(p,'utf8')) as T;
const write=(p:string,v:unknown)=>{mkdirSync(dirname(p),{recursive:true});writeFileSync(p,JSON.stringify(v,null,2)+'\n');};
const workspace=resolve('.'),original=join(workspace,'work/projects/starfield-farm');
const within=(parent:string,p:string)=>{const r=relative(parent,p);assert(r&&!r.startsWith('..')&&!isAbsolute(r));};
const walk=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
const configArg=argument('config');let config:GateConfig,configPath:string;
if(configArg){configPath=resolve(configArg);config=read<GateConfig>(configPath);within(join(workspace,'artifacts'),config.out);}
else{
 const base=join(workspace,'artifacts/starfield-farm-candidate-review-ui-20261109');mkdirSync(base,{recursive:true});
 const out=mkdtempSync(join(base,'run-')),root=join(out,'project');mkdirSync(root);
 const bound:Record<string,string>={};
 for(const name of ['project.aigame.json','assets','audio','capabilities','input','prefabs','replays','scenes','scripts','settings','tests','.ai','.agents']){
  const source=join(original,name);if(!existsSync(source))continue;cpSync(source,join(root,name),{recursive:true});
 }
 // No original .aigame/local, jobs, history, locks or user profile is copied.
 const manifest=read<Record<string,unknown>>(join(root,'project.aigame.json'));manifest.id=`local:candidate-review-${randomUUID().slice(0,8)}`;manifest.name='候选模型审阅 · 隔离验证';write(join(root,'project.aigame.json'),manifest);
 const fixtures=[
  {key:'rock',result:'artifacts/starfield-farm-tripo-batch01-20261109/rock/generation-result.json'},
  {key:'water-tank',result:'artifacts/starfield-farm-tripo-batch01-20261109/water-tank/generation-result.json'},
  {key:'scanner',result:'artifacts/starfield-farm-tripo-production-20261109/batches/main-models-v1/scanner/generation-result.json',noThumbnail:true},
  {key:'rigged',result:'artifacts/starfield-farm-tripo-production-20261109/rigging/batches/character-rigs-v1/indoor-body-rig/generation-result.json',noThumbnail:true},
 ];
 const jobs:StudioAssetJob[]=[],items:FixtureItem[]=[];
 const copyBound=(source:string,dest:string,expected?:string)=>{within(workspace,source);within(root,dest);const bytes=readFileSync(source);if(expected)assert.equal(hash(bytes),expected);mkdirSync(dirname(dest),{recursive:true});writeFileSync(dest,bytes);bound[source]=hash(bytes);};
 for(const item of fixtures){
  const resultPath=join(workspace,item.result),sourceJob=read<StudioAssetJob>(resultPath),job=structuredClone(sourceJob);bound[resultPath]=hash(readFileSync(resultPath));
  assert.equal(job.status,'awaitingReview');assert.equal(job.selectedCandidateId,null);assert.equal(job.candidates.length,1);
  job.credentialRef=null;job.providerOperationId=null;job.approval=null;job.estimatedCostCny=0;job.actualCostCny=0;job.costEstimateConfigured=false;
  job.createdAt=new Date(Date.UTC(2026,10,9,12,0,fixtures.length-jobs.length)).toISOString();job.updatedAt=job.createdAt;
  const candidate=job.candidates[0];candidate.recommendation=null;candidate.decision=null;candidate.reviewState='awaitingReview';
  copyBound(join(original,candidate.path),join(root,candidate.path),candidate.sha256);
  if(item.noThumbnail)delete candidate.previewImage;
  else if(candidate.previewImage)copyBound(join(original,candidate.previewImage.path),join(root,candidate.previewImage.path),candidate.previewImage.sha256);
  let reference:FixtureItem['reference']=null;
  if(typeof job.parameters.imagePath==='string'){
   assert.equal(typeof job.parameters.imageSha256,'string');const referenceHash=job.parameters.imageSha256 as string;
   copyBound(join(original,job.parameters.imagePath),join(root,job.parameters.imagePath),referenceHash);
   reference={path:job.parameters.imagePath,sha256:referenceHash};
  }
  jobs.push(job);items.push({key:item.key,jobId:job.id,candidateId:candidate.id,sha256:candidate.sha256,reference,thumbnail:!!candidate.previewImage});
 }
 const corrupt=structuredClone(jobs[0]);corrupt.id=`asset-job:${randomUUID()}`;corrupt.idempotencyKey=`idem:${randomUUID()}`;corrupt.toolCallId=`tool-call:${randomUUID()}`;corrupt.outputName='corrupt-review-fixture.glb';corrupt.createdAt='2026-11-09T11:00:00.000Z';
 const c=corrupt.candidates[0];c.id=`candidate:${randomUUID()}`;c.artifactId=`artifact:${randomUUID()}`;c.path=`.aigame/local/asset-candidates/${corrupt.id.replace(':','_')}/corrupt.glb`;delete c.previewImage;
 const invalid=Buffer.from('Deliberately invalid GLB for candidate error UI; not a generated artifact.');c.sha256=hash(invalid);c.bytes=invalid.length;mkdirSync(dirname(join(root,c.path)),{recursive:true});writeFileSync(join(root,c.path),invalid);jobs.push(corrupt);items.push({key:'corrupt',jobId:corrupt.id,candidateId:c.id,sha256:c.sha256,thumbnail:false});
 const jobsPath=join(root,'.aigame/local/asset-jobs/jobs.json');write(jobsPath,{schemaVersion:'2.0.0',jobs});
 const immutable=Object.fromEntries(walk(root).map(p=>[p,hash(readFileSync(p))]));
 config={out,root,appRoot:workspace,mainEntry:null,items,sourceBindings:bound,fixtureBindings:immutable,jobsPath,jobsSha256:hash(readFileSync(jobsPath)),scope:'ISOLATED_PROJECT_REAL_CANDIDATES_NO_PROVIDER_NETWORK'};
 configPath=join(out,'config.json');write(configPath,config);
}
if(argument('main')){config.mainEntry=resolve(argument('main')!);write(configPath,config);}
if(argument('app-root')){config.appRoot=resolve(argument('app-root')!);write(configPath,config);}
console.log(JSON.stringify({config:configPath,root:config.root,mainEntry:config.mainEntry}));
if(process.argv.includes('--prepare-only'))process.exit(0);
assert(config.mainEntry&&existsSync(config.mainEntry),'Pass --main=<current isolated built main.js>');
for(const[p,h]of Object.entries(config.sourceBindings))assert.equal(hash(readFileSync(p)),h,p);
const electronBuild=dirname(dirname(config.mainEntry));
const buildHashes=Object.fromEntries([config.mainEntry,join(electronBuild,'preload/preload.cjs'),...walk(join(electronBuild,'renderer'))].map(p=>[p,hash(readFileSync(p))]));
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_')&&key.includes('GATE'))delete env[key];
const electron=createRequire(import.meta.url)('electron'),probe=resolve('scripts/asset-candidate-review-probe.mjs');
const child=spawn(electron,[probe,configPath],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>{stderr+=b;});
const timer=setTimeout(()=>child.kill(),240000);
const exitCode=await new Promise<number|null>((done,fail)=>{child.once('close',done);child.once('error',fail);}).finally(()=>clearTimeout(timer));
const changedSources=Object.entries(config.sourceBindings).filter(([p,h])=>!existsSync(p)||hash(readFileSync(p))!==h).map(([p])=>p);
const changedFixture=Object.entries(config.fixtureBindings).filter(([p,h])=>!existsSync(p)||hash(readFileSync(p))!==h).map(([p])=>p);
const changedBuild=Object.entries(buildHashes).filter(([p,h])=>!existsSync(p)||hash(readFileSync(p))!==h).map(([p])=>p);
write(join(config.out,'process.json'),{exitCode,stdout,stderr,changedSources,changedFixture,changedBuild,buildHashes,electron,probeSha256:hash(readFileSync(probe)),mainSha256:hash(readFileSync(config.mainEntry)),jobsUnchanged:hash(readFileSync(config.jobsPath))===config.jobsSha256});
assert.deepEqual(changedSources,[]);assert.deepEqual(changedFixture,[]);assert.deepEqual(changedBuild,[]);const reportPath=join(config.out,'ui-result.json'),report=read<{status:string}>(reportPath);assert.equal(exitCode,0,reportPath);assert.equal(report.status,'PASS',reportPath);
