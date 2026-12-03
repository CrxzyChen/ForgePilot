import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,symlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {ProjectError} from '../../studio/contracts/project.ts';
import {parseControllerUploadSourceTarget} from '../../studio/contracts/native-player-controller-upload-source.ts';
import {verifyPlayerControllerUploadSource as verify} from '../../studio/workspace/player-controller-upload-source.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
import {assertJsonReturnBudget} from '../../studio/contracts/json-return-budget.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const fixturePath='artifacts/engine-functional/r17-controller-upload-events/fixture-3s39lc/fixture.json',fixture=readJson(fixturePath);
const base=resolve('artifacts/engine-functional/r17-controller-upload-source');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'host-')),root=join(out,'project');cpSync(fixture.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
const manifestPath=join(root,'scripts/runtime.json'),manifest=readJson(manifestPath),catalogPath=join(root,manifest.resource_catalog),catalog=readJson(catalogPath);
const catalogBytes=readFileSync(catalogPath),manifestBytes=readFileSync(manifestPath),hash=b=>createHash('sha256').update(b).digest('hex');
const file=(role,path)=>({format:'native-player-controller-upload-source-target/1',role,resource:{path,contentSha256:hashFile(join(root,path))}});
const targets=[file('controller','animations/controllers.json'),file('base','animations/controller-base.json'),file('animation','animations/source.animation.json'),...catalog.resources.filter(r=>r.id!=='mesh:r15-cube').map(r=>({format:'native-player-controller-upload-source-target/1',role:'mesh',resource:{id:r.id,contentSha256:r.sourceHash}}))];
const admit=()=>{},arg='PLAYER_CONTROLLER_UPLOAD_SOURCE_ARGUMENT',error=suffix=>({code:'PLAYER_CONTROLLER_UPLOAD_SOURCE_'+suffix});
const mutations=[['format',t=>t.format='other'],['role',t=>t.role='skin'],['extra',t=>t.slot=1],['missing',t=>delete t.resource],['resource-extra',t=>t.resource.slot=0],['resource-missing',t=>delete t.resource.contentSha256],['hash-case',t=>t.resource.contentSha256='A'.repeat(64)],['hash-length',t=>t.resource.contentSha256='a'.repeat(63)],['null',t=>t.resource=null],['extension',t=>t.resource.path='a.glb'],...['../x.json','/x.json','C:/x.json','a\\x.json','a//x.json','a/./x.json','a/../x.json','a /x.json','a./x.json','.GIT/x.json','a/.AIGAME/x.json','CON.json','a/com¹.json','a/lpt9.json','a/x?.json','a/x|.json','a/x*.json','a/x<.json','a/x>.json','a/x".json','a/\u0080.json','a/\ud800.json','x'.repeat(4097)+'.json'].map((p,i)=>['path-'+i,t=>t.resource.path=p])];
const cases=[
 {id:'actual-controller-base-animation-and-model-raw-bytes',async run(){for(const t of targets){const r=await verify(root,t,admit);assert.deepEqual(r.target,t);assert.equal(hashFile(join(root,r.resolved.path)),t.resource.contentSha256);assert.equal(r.bytes,readFileSync(join(root,r.resolved.path)).length);assert.equal(r.assetKind,t.role==='mesh'?'mesh':'json');if(t.role==='mesh'){assert.deepEqual(r.mapping,{manifestSha256:hash(manifestBytes),catalog:{path:manifest.resource_catalog,sha256:hash(catalogBytes)}});}else assert.equal(r.mapping,null);}return{actualTargets:targets.length,readOnly:true};}},
 {id:'exact-detached-target-admission',async run(){for(const[id,mutate]of mutations){const t=structuredClone(targets[0]);mutate(t);assert.throws(()=>parseControllerUploadSourceTarget(t),{code:arg},id);}for(const id of ['pointer:0','mesh:','mesh:bad id','mesh:'+'a'.repeat(4097)])assert.throws(()=>parseControllerUploadSourceTarget({...targets[3],resource:{...targets[3].resource,id}}),{code:arg});const t=structuredClone(targets[0]),pending=verify(root,t,admit);t.resource.path='wrong.json';assert.deepEqual((await pending).target,targets[0]);return{pathAndShapeControls:mutations.map(([id])=>id),semanticControls:4,detached:true};}},
 {id:'current-catalog-membership-and-version-admission',async run(){
  const changes=[c=>c.version='native-resource-catalog/2',c=>c.resources=[],c=>c.resources.push({...c.resources[0]}),c=>c.resources[0].kind='image',c=>c.resources[0].sourceHash='0'.repeat(64),c=>c.resources[0].projectPath='../x.glb',c=>c.resources[0].projectPath='assets/x.png'];
  try{for(const change of changes){const c=structuredClone(catalog);change(c);writeFileSync(catalogPath,JSON.stringify(c));await assert.rejects(verify(root,targets[3],admit),error('MEMBERSHIP'));}}finally{writeFileSync(catalogPath,catalogBytes);}
  try{for(const change of [m=>m.version='game-project/8',m=>m.resource_catalog='../x.json',m=>delete m.resource_catalog]){const m=structuredClone(manifest);change(m);writeFileSync(manifestPath,JSON.stringify(m));await assert.rejects(verify(root,targets[3],admit),error('MEMBERSHIP'));}}finally{writeFileSync(manifestPath,manifestBytes);}
  return{catalogControls:changes.length,manifestControls:3};
 }},
 {id:'stale-hashes-json-format-read-and-regular-file',async run(){
  for(const t of targets){const old=structuredClone(t);old.resource.contentSha256='0'.repeat(64);await assert.rejects(verify(root,old,admit),error(t.role==='mesh'?'MEMBERSHIP':'STALE'));}
  for(const p of [manifestPath,catalogPath]){const before=readFileSync(p);try{for(const b of [Buffer.from('{'),Buffer.from([255]),Buffer.from('[]')]){writeFileSync(p,b);await assert.rejects(verify(root,targets[3],admit),error('FORMAT'));}}finally{writeFileSync(p,before);}}
  await assert.rejects(verify(root,{...targets[0],resource:{...targets[0].resource,path:'missing.json'}},admit),error('READ'));mkdirSync(join(root,'directory.json'));await assert.rejects(verify(root,{...targets[0],resource:{...targets[0].resource,path:'directory.json'}},admit),error('PATH'));return{staleControls:7,formatControls:6,ioControls:2};
 }},
 {id:'exact-json-manifest-and-catalog-budgets',async run(){
  const p=join(root,'animations/bound.json'),b=Buffer.alloc(4194304,32);writeFileSync(p,b);const t=file('base','animations/bound.json');assert.equal((await verify(root,t,admit)).bytes,b.length);writeFileSync(p,Buffer.concat([b,Buffer.from(' ')]));await assert.rejects(verify(root,t,admit),error('BUDGET'));
  for(const[p,bytes,limit]of [[manifestPath,manifestBytes,1048576],[catalogPath,catalogBytes,4194304]]){try{const bounded=Buffer.concat([bytes,Buffer.alloc(limit-bytes.length,32)]);writeFileSync(p,bounded);await verify(root,targets[3],admit);writeFileSync(p,Buffer.concat([bounded,Buffer.from(' ')]));await assert.rejects(verify(root,targets[3],admit),error('BUDGET'));}finally{writeFileSync(p,bytes);}}
  return{json:4194304,manifest:1048576,catalog:4194304,allOneByteOverRejected:true};
 }},
 {id:'model64mib-chunk-cancellation-and-mapping-change-during-read',async run(){
  const bytes=Buffer.alloc(67108864,7),path='assets/bound.glb',p=join(root,path);writeFileSync(p,bytes);
  const c=structuredClone(catalog);c.resources[0].projectPath=path;c.resources[0].sourceHash=hash(bytes);writeFileSync(catalogPath,JSON.stringify(c));const currentCatalog=readFileSync(catalogPath),t={...targets[3],resource:{...targets[3].resource,contentSha256:hash(bytes)}};
  try{
   let checkpoints=0;assert.equal((await verify(root,t,()=>checkpoints++)).bytes,67108864);assert(checkpoints>1024);
   for(const after of [80,checkpoints]){let count=0;await assert.rejects(verify(root,t,()=>{if(++count===after)throw new ProjectError('WORKSPACE_CLOSED','closed');}),{code:'WORKSPACE_CLOSED'});assert.equal(count,after);}
   for(const[p,before]of [[manifestPath,manifestBytes],[catalogPath,currentCatalog]]){let count=0;try{await assert.rejects(verify(root,t,()=>{if(++count===80)writeFileSync(p,Buffer.concat([before,Buffer.from(' ')]));}),error('STALE'));}finally{writeFileSync(p,before);}}
   writeFileSync(p,Buffer.concat([bytes,Buffer.from('x')]));await assert.rejects(verify(root,t,admit),error('BUDGET'));
   return{exactBytes:67108864,oneByteOverRejected:true,checkpoints,cancellationPoints:2,metadataChangesDuringRead:2};
  }finally{writeFileSync(catalogPath,catalogBytes);}
 }},
 {id:'junction-path-escape-and-inside-alias',async run(){
  const contained=join(out,'contained');mkdirSync(contained);symlinkSync(join(root,'animations'),join(contained,'animations'),'junction');await assert.rejects(verify(contained,targets[0],admit),error('PATH'));symlinkSync(join(root,'animations'),join(root,'alias'),'junction');await assert.rejects(verify(root,{...targets[0],resource:{...targets[0].resource,path:'alias/controllers.json'}},admit),error('PATH'));return{aliasesRejected:2};
 }},
 {id:'owner-cancellation-across-file-io',async run(){for(const after of [1,2,5,9]){let points=0;await assert.rejects(verify(root,targets[0],()=>{if(++points===after)throw new ProjectError('WORKSPACE_CLOSED','closed');}),{code:'WORKSPACE_CLOSED'});assert.equal(points,after);}return{cancellationPoints:4};}},
 {id:'exact-host-and-complete-mcp-wire-boundaries',run(){const size=v=>Buffer.byteLength(JSON.stringify(v));const value={padding:''};value.padding='x'.repeat(16384-size(value));assertJsonReturnBudget(value,16384,{exceeded:()=>Error('BYTES'),invalid:()=>Error('SHAPE')});value.padding+='x';assert.throws(()=>assertJsonReturnBudget(value,16384,{exceeded:()=>Error('BYTES'),invalid:()=>Error('SHAPE')}),/BYTES/u);const result={content:[],structuredContent:{},padding:''};result.padding='x'.repeat(57344-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.controller-source',1,result))+1,57344);result.padding+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.controller-source',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});return{host:16384,completeMcpWire:57344,allOneByteOverRejected:true};}},
];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','controller-upload-source-host','SCOPED_SOURCE_ADMISSION',cases,[process.argv[1],fixturePath,'docs/design/R17-CONTROLLER-UPLOAD-SOURCE-v1.json',...walk(fixture.root).filter(p=>!p.split(/[\\/]/u).includes('.aigame')),...Object.keys(deps.metafile.inputs)]);
