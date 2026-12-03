import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,symlinkSync,truncateSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {ProjectError} from '../../studio/contracts/project.ts';
import {parseFrameImageSourceTarget} from '../../studio/contracts/native-player-frame-image-source.ts';
import {verifyPlayerFrameImageSource as verify} from '../../studio/workspace/player-frame-image-source.ts';
import {admitMcpToolEnvelope} from '../../studio/server/mcp-wire-admission.ts';
import {assertJsonReturnBudget} from '../../studio/contracts/json-return-budget.ts';
import {readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const fixturePath='artifacts/engine-functional/R17/player-diagnostic-commands-v14/run-AFfxF7/result.json',fixture=readJson(fixturePath),raw=Object.keys(fixture.artifactHashes).find(p=>p.endsWith('observations.json')),f=readJson(raw).find(r=>r.id==='ui2'&&r.entry==='human-service');
const jpegPath='artifacts/engine-functional/r17-frame-image-source/fixture.jpg';
const base=resolve('artifacts/engine-functional/r17-frame-image-source');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'host-')),root=join(out,'project');cpSync(f.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
const manifestPath=join(root,'scripts/runtime.json'),manifest=readJson(manifestPath),catalogPath=join(root,manifest.resource_catalog),catalog=readJson(catalogPath),entry=catalog.resources.find(r=>r.kind==='image'),imagePath=join(root,entry.projectPath),imageBytes=readFileSync(imagePath);
const catalogBytes=readFileSync(catalogPath),manifestBytes=readFileSync(manifestPath),hash=b=>createHash('sha256').update(b).digest('hex');
const target={format:'native-player-frame-image-source-target/1',role:'image',resource:{id:entry.id,contentSha256:entry.sourceHash}},admit=()=>{},error=suffix=>({code:'PLAYER_FRAME_IMAGE_SOURCE_'+suffix});
const mutations=[['format',t=>t.format='other'],['role',t=>t.role='font'],['extra',t=>t.slot=1],['missing',t=>delete t.resource],['resource-extra',t=>t.resource.path='assets/neutral-ui.png'],['resource-missing',t=>delete t.resource.contentSha256],['hash-case',t=>t.resource.contentSha256='A'.repeat(64)],['hash-length',t=>t.resource.contentSha256='a'.repeat(63)],['null',t=>t.resource=null],...['image:','image:bad id','ui2:image:private','image:\ud800','image:'+'a'.repeat(4097)].map((id,i)=>['id-'+i,t=>t.resource.id=id])];
async function catalogChange(change,run){const c=structuredClone(catalog);change(c,c.resources.find(r=>r.kind==='image'));writeFileSync(catalogPath,JSON.stringify(c));try{return await run();}finally{writeFileSync(catalogPath,catalogBytes);}}
const cases=[
 {id:'actual-png-jpeg-and-generic-semantic-membership',async run(){
  const actual=await verify(root,target,admit);assert.deepEqual(actual.target,target);assert.equal(actual.resolved.path,entry.projectPath);assert.equal(actual.bytes,imageBytes.length);assert.deepEqual(actual.mapping,{manifestSha256:hash(manifestBytes),catalog:{path:manifest.resource_catalog,sha256:hash(catalogBytes)}});
  const jpeg=readFileSync(jpegPath);writeFileSync(join(root,'assets/fixture.jpg'),jpeg);const t={...target,resource:{id:'asset:ui-photo',contentSha256:hash(jpeg)}};
  await catalogChange((c,r)=>Object.assign(r,{id:t.resource.id,projectPath:'assets/fixture.jpg',sourceHash:t.resource.contentSha256}),async()=>{const v=await verify(root,t,admit);assert.equal(v.bytes,jpeg.length);assert.equal(v.resolved.path,'assets/fixture.jpg');});
  return{actualFormats:['png','jpeg'],genericSemanticId:true,rawBytesOnlyNoDecoder:true};
 }},
 {id:'exact-detached-target-admission',async run(){for(const[id,mutate]of mutations){const t=structuredClone(target);mutate(t);assert.throws(()=>parseFrameImageSourceTarget(t),error('ARGUMENT'),id);}const t=structuredClone(target),pending=verify(root,t,admit);t.resource.id='image:changed';assert.deepEqual((await pending).target,target);return{controls:mutations.map(([id])=>id),detached:true};}},
 {id:'current-version-catalog-and-path-membership',async run(){
  const changes=[c=>c.version='native-resource-catalog/2',c=>c.resources=[],(c,r)=>c.resources.push({...r}),(c,r)=>r.kind='mesh',(c,r)=>r.sourceHash='0'.repeat(64),...['../x.png','/x.png','C:/x.png','a\\x.png','a//x.png','a/./x.png','a/../x.png','a /x.png','a./x.png','.GIT/x.png','a/.AIGAME/x.png','CON.png','a/com¹.png','a/lpt9.png','a/x?.png','a/x|.png','a/x*.png','a/x<.png','a/x>.png','a/x".png','a/\u0080.png','a/\ud800.png','x'.repeat(4097)+'.png','assets/image.svg'].map(p=>(c,r)=>r.projectPath=p)];
  for(const change of changes)await catalogChange(change,()=>assert.rejects(verify(root,target,admit),error('MEMBERSHIP')));
  try{for(const change of [m=>m.version='game-project/9',m=>m.resource_catalog='../x.json',m=>delete m.resource_catalog]){const m=structuredClone(manifest);change(m);writeFileSync(manifestPath,JSON.stringify(m));await assert.rejects(verify(root,target,admit),error('MEMBERSHIP'));}}finally{writeFileSync(manifestPath,manifestBytes);}
  return{catalogControls:changes.length,manifestControls:3};
 }},
 {id:'changed-raw-bytes-format-read-and-regular-file',async run(){
  try{writeFileSync(imagePath,Buffer.concat([imageBytes,Buffer.from('x')]));await assert.rejects(verify(root,target,admit),error('STALE'));}finally{writeFileSync(imagePath,imageBytes);}
  for(const p of [manifestPath,catalogPath]){const before=readFileSync(p);try{for(const b of [Buffer.from('{'),Buffer.from([255]),Buffer.from('[]')]){writeFileSync(p,b);await assert.rejects(verify(root,target,admit),error('FORMAT'));}}finally{writeFileSync(p,before);}}
  await catalogChange((c,r)=>r.projectPath='assets/missing.png',()=>assert.rejects(verify(root,target,admit),error('READ')));mkdirSync(join(root,'assets/directory.png'));await catalogChange((c,r)=>r.projectPath='assets/directory.png',()=>assert.rejects(verify(root,target,admit),error('PATH')));return{staleBytes:true,formatControls:6,ioControls:2};
 }},
 {id:'exact-manifest-and-catalog-budgets',async run(){for(const[p,bytes,limit]of [[manifestPath,manifestBytes,1048576],[catalogPath,catalogBytes,4194304]]){try{const bounded=Buffer.concat([bytes,Buffer.alloc(limit-bytes.length,32)]);writeFileSync(p,bounded);await verify(root,target,admit);writeFileSync(p,Buffer.concat([bounded,Buffer.from(' ')]));await assert.rejects(verify(root,target,admit),error('BUDGET'));}finally{writeFileSync(p,bytes);}}return{manifest:1048576,catalog:4194304,oneByteOverRejected:true};}},
 {id:'raw64mib-bound-cancellation-and-mapping-or-file-change',async run(){
  const bytes=Buffer.alloc(67108864,7),path='assets/bound.png',p=join(root,path);writeFileSync(p,bytes);const t={...target,resource:{...target.resource,contentSha256:hash(bytes)}};
  return catalogChange((c,r)=>Object.assign(r,{projectPath:path,sourceHash:t.resource.contentSha256}),async()=>{
   const currentCatalog=readFileSync(catalogPath);let checkpoints=0;assert.equal((await verify(root,t,()=>checkpoints++)).bytes,67108864);assert(checkpoints>1024);
   for(const after of [80,checkpoints]){let count=0;await assert.rejects(verify(root,t,()=>{if(++count===after)throw new ProjectError('WORKSPACE_CLOSED','closed');}),{code:'WORKSPACE_CLOSED'});assert.equal(count,after);}
   for(const[file,before]of [[manifestPath,manifestBytes],[catalogPath,currentCatalog]]){let count=0;try{await assert.rejects(verify(root,t,()=>{if(++count===80)writeFileSync(file,Buffer.concat([before,Buffer.from(' ')]));}),error('STALE'));}finally{writeFileSync(file,before);}}
   let count=0;await assert.rejects(verify(root,t,()=>{if(++count===80)truncateSync(p,1024);}),error('STALE'));writeFileSync(p,bytes);truncateSync(p,67108865);await assert.rejects(verify(root,t,admit),error('BUDGET'));
   return{exactBytes:67108864,oneByteOverRejected:true,checkpoints,cancellationPoints:2,mappingMutations:2,fileMutation:true,rawBoundaryFixtureNotDecodedImage:true};
  });
 }},
 {id:'junction-inside-and-outside-rejected',async run(){const outside=join(out,'outside');mkdirSync(outside);writeFileSync(join(outside,'image.png'),imageBytes);symlinkSync(outside,join(root,'outside-alias'),'junction');symlinkSync(join(root,'assets'),join(root,'inside-alias'),'junction');for(const path of ['outside-alias/image.png','inside-alias/neutral-ui.png'])await catalogChange((c,r)=>r.projectPath=path,()=>assert.rejects(verify(root,target,admit),error('PATH')));return{aliasesRejected:2};}},
 {id:'owner-cancellation-across-file-io',async run(){for(const after of [1,2,5,9]){let points=0;await assert.rejects(verify(root,target,()=>{if(++points===after)throw new ProjectError('WORKSPACE_CLOSED','closed');}),{code:'WORKSPACE_CLOSED'});assert.equal(points,after);}return{cancellationPoints:4};}},
 {id:'exact-host-and-complete-mcp-wire-boundaries',run(){const size=v=>Buffer.byteLength(JSON.stringify(v));const value={padding:''};value.padding='x'.repeat(16384-size(value));assertJsonReturnBudget(value,16384,{exceeded:()=>Error('BYTES'),invalid:()=>Error('SHAPE')});value.padding+='x';assert.throws(()=>assertJsonReturnBudget(value,16384,{exceeded:()=>Error('BYTES'),invalid:()=>Error('SHAPE')}),/BYTES/u);const result={content:[],structuredContent:{},padding:''};result.padding='x'.repeat(57344-1-size({jsonrpc:'2.0',id:1,result}));assert.equal(size(admitMcpToolEnvelope('player.diagnostics.frame-source',1,result))+1,57344);result.padding+='x';assert.throws(()=>admitMcpToolEnvelope('player.diagnostics.frame-source',1,result),{code:'MCP_RESPONSE_ENVELOPE_LIMIT'});return{host:16384,completeMcpWire:57344,oneByteOverRejected:true};}}
];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','frame-image-source-host','SCOPED_SOURCE_ADMISSION',cases,[process.argv[1],fixturePath,raw,jpegPath,'docs/design/R17-FRAME-IMAGE-SOURCE-v1.json',...walk(f.root).filter(p=>!p.split(/[\\/]/u).includes('.aigame')),...Object.keys(deps.metafile.inputs)]);
