import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {animationSourceFixture} from './r17-animation-source-fixture.mjs';
import {readPlayerAnimationUploadResource} from '../../studio/workspace/player-animation-upload-source.ts';
import {disposeStaticResourceDocument} from '../../studio/electron/renderer/static-resource-document.ts';
import {prepareAnimationResourceDocument,admitAnimationSourceReceipt} from '../../studio/electron/renderer/animation-resource-document.ts';
import {runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx',ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const selected={};function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&['openAnimationUploadResource','closeDocuments'].includes(node.name.text))selected[node.name.text]=node;ts.forEachChild(node,visit);}visit(ast);
const code=Object.entries(selected).map(([name,node])=>ts.transpileModule('const '+node.getText(ast)+';globalThis.'+name+'='+name+';',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText).join('\n');assert.equal(Object.keys(selected).length,2);
const fixture=animationSourceFixture('document'),target=fixture.target;
const actual=await readPlayerAnimationUploadResource(fixture.root,target,()=>{}),documentPath=actual.resolved.path,png=actual.data;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const verification=()=>{const {data:_,...rest}=actual;return {...structuredClone(rest),format:'native-player-animation-upload-source-verification/1',sessionId:'player:fixture'};};
const receipt=()=>{const {sessionId:_,...r}=verification();return {...r,format:'animation-upload-resource/1',data:Uint8Array.from(png)};};
async function scenario(mode){
 let release,owner=true,generation=true,buffer,document,documents=mode==='existing-tab'?[{path:documentPath,kind:'code',pinned:true,title:'existing'}]:[];const confirmed=mode!=='close-cancel';const effects=[],disposed=[];
 const life={current:{alive:true,root:'D:/controlled/project'}},ref={current:null};
 if(mode==='replace-image')ref.current={target,display:'image',preview:URL.createObjectURL(new Blob(['previous']))};
 if(mode==='dirty-before')buffer={source:'draft',savedSource:'saved'};
 const context={workspace:{root:'D:/controlled/project'},window:{confirm:()=>confirmed,aiGameStudio:{workspace:{animationUploadResource:()=>new Promise(r=>{release=r;})}}},unwrap:v=>v,
  staticResourceLife:life,staticResourceRef:ref,
  documentSession:{generation:()=>1,isCurrent:()=>generation,getSnapshot:()=>({buffers:buffer?{[documentPath]:buffer}:{}}),updateDocuments:f=>{documents=f(documents);effects.push('documents');},activateDocument:path=>effects.push(['activate',path]),close:()=>confirmed},
  setStaticResourceDocument:v=>{document=v;effects.push('preview');},setStaticResourcePaths:()=>effects.push('paths'),
  prepareAnimationResourceDocument:async(...args)=>{const result=await prepareAnimationResourceDocument(...args);if(mode==='dirty-after-hash')buffer={source:'late draft',savedSource:'saved'};return result;},
  disposeStaticResourceDocument:v=>{if(v)disposed.push(v.preview);disposeStaticResourceDocument(v);},
  modelClient:{current:null},setModelHistory:()=>{},setDocumentTabMenu:()=>{}};
 vm.createContext(context);vm.runInContext(code,context);
 const pending=context.openAnimationUploadResource(target,verification(),()=>owner);
 if(mode==='dirty-before'){await assert.rejects(pending,/STATIC_UPLOAD_RESOURCE_DIRTY/u);assert(!release);assert.deepEqual(effects,[]);return{mode,noRead:true,noMutation:true};}
 assert(release);const value=receipt();
 if(mode==='wrong-bytes')value.data[0]^=1;
 if(mode==='wrong-length')value.bytes++;
 if(mode==='wrong-family')value.assetKind='image';
 if(mode==='wrong-target')value.target.resource.skinId='skin:other';
 if(mode==='wrong-mapping')value.mapping={manifestSha256:'a'.repeat(64),catalog:{path:'a.json',sha256:'b'.repeat(64)}};
 if(mode==='dirty-during-read')buffer={source:'draft',savedSource:'saved'};
 if(mode==='retired-owner')owner=false;
 if(mode==='retired-document')generation=false;
 if(mode==='retired-project')life.current.root='D:/controlled/other';
 if(mode==='unmounted')life.current.alive=false;
 const rejects=['wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mapping','dirty-during-read','dirty-after-hash'].includes(mode);
 const checked=rejects?assert.rejects(pending,/(?:STATIC_UPLOAD_RESOURCE_DIRTY|ANIMATION_UPLOAD_RESOURCE_HASH|PLAYER_ANIMATION_UPLOAD_SOURCE_PROTOCOL)/u):pending;
 release(value);await checked;
 if(['valid','existing-tab','replace-image','close-success','close-cancel'].includes(mode)){
  assert.equal(document.contentSha256,target.resource.sourceSha256);assert.equal(document.projectRoot,'D:/controlled/project');assert.equal(documents[0].kind,'resource');assert(effects.some(e=>Array.isArray(e)&&e[0]==='activate'));
  assert.equal(document.display,'text');assert.equal(document.preview,new TextDecoder().decode(png.subarray(0,65536),{stream:true}));
  if(mode==='existing-tab')assert.equal(documents[0].pinned,true);
  if(mode==='replace-image')assert.equal(disposed.length,1);
  if(mode.startsWith('close-')){const before=disposed.length;context.closeDocuments([documentPath]);assert.equal(disposed.length,before+(confirmed?1:0));if(confirmed)assert.equal(ref.current,null);else assert(ref.current);}
  disposeStaticResourceDocument(ref.current);
 }else{assert.deepEqual(effects,[],'No preview/document mutation before exact-byte admission');if(mode==='dirty-after-hash')assert.equal(disposed.length,1);}
 return{mode,effects,disposed:disposed.length};
}
const cases=['valid','existing-tab','wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mapping','dirty-before','dirty-during-read','dirty-after-hash','retired-owner','retired-document','retired-project','unmounted','replace-image','close-success','close-cancel'].map(mode=>({id:mode,run:()=>scenario(mode)}));
cases.push({id:'both-roles-real-bytes-and-receipt-negatives',async run(){
 for(const role of ['animation','mesh']){const t={...target,role},v=await readPlayerAnimationUploadResource(fixture.root,t,()=>{}),{data,...rest}=v,r={...rest,format:'native-player-animation-upload-source-verification/1',sessionId:'player:fixture'},value={...v,format:'animation-upload-resource/1'};
 const prepared=await prepareAnimationResourceDocument(value,t,r,()=>true);assert.equal(prepared.contentSha256,hash(data));assert.equal(prepared.display,role==='animation'?'text':'hex');assert(prepared.truncated);assert(prepared.preview.length<=65536);
 const changes=[x=>x.sessionId='player:other',x=>x.target.resource.skinId='skin:other',x=>x.inputs.mesh.sha256='a'.repeat(64),x=>x.inputs.animation.sha256='b'.repeat(64),x=>x.inputs.animation.path='../x.json',x=>x.inputs.mesh.path='CON.glb',x=>x.mapping.skins.path='../x.json',x=>x.inputs.animation.bytes=4194305,x=>x.inputs.mesh.bytes=67108865,x=>x.scope='CAUSE',x=>x.assetKind='image',x=>x.extra=1];
 for(const change of changes){const bad=structuredClone(r);change(bad);assert.throws(()=>admitAnimationSourceReceipt(bad,t,'player:fixture'),/PROTOCOL/u);}
 const changed=structuredClone(value);changed.mapping.catalog.sha256='c'.repeat(64);await assert.rejects(prepareAnimationResourceDocument(changed,t,r,()=>true),/PROTOCOL/u);
 }
 return{roles:2,invalidReceipts:24,textBytes:65536,hexBytes:256,mappingRechecked:true};
}});


cases.push({id:'obj-text-boundary-utf8-split-and-invalid-byte-fallback',async run(){
 const split=Buffer.alloc(65538,120);split.set(Buffer.from('骨'),65535);
 for(const data of [split,Buffer.from([255,1])]){
  const t=structuredClone(target);t.role='mesh';t.resource.meshSha256=hash(data);
  const r=verification();r.target=t;r.inputs.mesh={path:'assets/preview.obj',sha256:hash(data),bytes:data.length};r.resolved={path:r.inputs.mesh.path,contentSha256:hash(data)};r.bytes=data.length;r.assetKind='mesh';
  const {sessionId:_,...rest}=r;const document=await prepareAnimationResourceDocument({...rest,format:'animation-upload-resource/1',data},t,r,()=>true);
  assert.equal(document.contentSha256,hash(data));
  if(data===split){assert.equal(document.display,'text');assert.equal(document.preview,'x'.repeat(65535));assert(document.truncated);}else{assert.equal(document.display,'hex');assert.equal(document.preview,'00000000  ff 01');assert(!document.truncated);}
 }
 return{maxTextBytes:65536,incompleteUtf8TailOmitted:true,invalidObjBytesShownAsHex:true};
}});
await runEngineGate('R17','r17-studio-ai-delivery/1','animation-resource-document','ACTUAL_WORKBENCH_FUNCTION_WITH_CONTROLLED_BYTES',cases,[process.argv[1],source,...fixture.inputs,'studio/electron/renderer/static-resource-document.ts','studio/electron/renderer/animation-resource-document.ts','docs/design/R17-ANIMATION-SOURCE-WORKBENCH-v1.json']);
