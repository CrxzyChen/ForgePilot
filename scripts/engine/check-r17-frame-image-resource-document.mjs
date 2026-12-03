import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {disposeStaticResourceDocument} from '../../studio/electron/renderer/static-resource-document.ts';
import {prepareFrameImageResourceDocument,admitFrameImageSourceReceipt} from '../../studio/electron/renderer/frame-image-resource-document.ts';
import {runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx',ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const selected={};function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&['openFrameImageResource','closeDocuments'].includes(node.name.text))selected[node.name.text]=node;ts.forEachChild(node,visit);}visit(ast);
const code=Object.entries(selected).map(([name,node])=>ts.transpileModule('const '+node.getText(ast)+';globalThis.'+name+'='+name+';',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText).join('\n');assert.equal(Object.keys(selected).length,2);
const pngPath='artifacts/engine-functional/r17-static-upload-events/gpu-61884-1791884425254177800/inputs/image-v1.png',png=readFileSync(pngPath),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sourcePath='assets/image.png';
const target={format:'native-player-frame-image-source-target/1',role:'image',resource:{id:'image:fixture',contentSha256:hash(png)}};
const verification=()=>({format:'native-player-frame-image-source-verification/1',sessionId:'player:fixture',target:structuredClone(target),resolved:{path:sourcePath,contentSha256:target.resource.contentSha256},bytes:png.length,assetKind:'image',mapping:{manifestSha256:'a'.repeat(64),catalog:{path:'assets/resources.json',sha256:'b'.repeat(64)}},scope:'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION'});
const receipt=()=>{const {sessionId:_,...r}=verification();return {...r,format:'frame-image-upload-resource/1',data:Uint8Array.from(png),image:{mime:'image/png',width:4,height:4}};};
async function scenario(mode){
 let release,owner=true,generation=true,buffer,document,documents=mode==='existing-tab'?[{path:sourcePath,kind:'code',pinned:true,title:'existing'}]:[];const confirmed=mode!=='close-cancel';const effects=[],disposed=[];
 const life={current:{alive:true,root:'D:/controlled/project'}},ref={current:null};
 if(mode==='replace-image')ref.current={target,display:'image',preview:URL.createObjectURL(new Blob(['previous']))};
 if(mode==='dirty-before')buffer={source:'draft',savedSource:'saved'};
 const context={workspace:{root:'D:/controlled/project'},window:{confirm:()=>confirmed,aiGameStudio:{workspace:{frameImageUploadResource:()=>new Promise(r=>{release=r;})}}},unwrap:v=>v,
  staticResourceLife:life,staticResourceRef:ref,
  documentSession:{generation:()=>1,isCurrent:()=>generation,getSnapshot:()=>({buffers:buffer?{[sourcePath]:buffer}:{}}),updateDocuments:f=>{documents=f(documents);effects.push('documents');},activateDocument:path=>effects.push(['activate',path]),close:()=>confirmed},
  setStaticResourceDocument:v=>{document=v;effects.push('preview');},setStaticResourcePaths:()=>effects.push('paths'),
  prepareFrameImageResourceDocument:async(...args)=>{const result=await prepareFrameImageResourceDocument(...args);if(mode==='dirty-after-hash')buffer={source:'late draft',savedSource:'saved'};return result;},
  disposeStaticResourceDocument:v=>{if(v)disposed.push(v.preview);disposeStaticResourceDocument(v);},
  modelClient:{current:null},setModelHistory:()=>{},setDocumentTabMenu:()=>{}};
 vm.createContext(context);vm.runInContext(code,context);
 const pending=context.openFrameImageResource(target,verification(),()=>owner);
 if(mode==='dirty-before'){await assert.rejects(pending,/STATIC_UPLOAD_RESOURCE_DIRTY/u);assert(!release);assert.deepEqual(effects,[]);return{mode,noRead:true,noMutation:true};}
 assert(release);const value=receipt();
 if(mode==='wrong-bytes')value.data[0]^=1;
 if(mode==='wrong-length')value.bytes++;
 if(mode==='wrong-family')value.assetKind='json';
 if(mode==='wrong-target')value.target.resource.id='image:other';
 if(mode==='wrong-mapping')value.mapping={manifestSha256:'c'.repeat(64),catalog:{path:'a.json',sha256:'b'.repeat(64)}};
 if(mode==='dirty-during-read')buffer={source:'draft',savedSource:'saved'};
 if(mode==='retired-owner')owner=false;
 if(mode==='retired-document')generation=false;
 if(mode==='retired-project')life.current.root='D:/controlled/other';
 if(mode==='unmounted')life.current.alive=false;
 const rejects=['wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mapping','dirty-during-read','dirty-after-hash'].includes(mode);
 const checked=rejects?assert.rejects(pending,/(?:STATIC_UPLOAD_RESOURCE_DIRTY|FRAME_IMAGE_RESOURCE_HASH|PLAYER_FRAME_IMAGE_SOURCE_PROTOCOL)/u):pending;
 release(value);await checked;
 if(['valid','existing-tab','replace-image','close-success','close-cancel'].includes(mode)){
  assert.equal(document.contentSha256,target.resource.contentSha256);assert.equal(document.projectRoot,'D:/controlled/project');assert.equal(documents[0].kind,'resource');assert(effects.some(e=>Array.isArray(e)&&e[0]==='activate'));
  assert.equal(document.display,'image');assert.equal(hash(new Uint8Array(await(await fetch(document.preview)).arrayBuffer())),target.resource.contentSha256);
  if(mode==='existing-tab')assert.equal(documents[0].pinned,true);
  if(mode==='replace-image')assert.equal(disposed.length,1);
  if(mode.startsWith('close-')){const before=disposed.length;context.closeDocuments([sourcePath]);assert.equal(disposed.length,before+(confirmed?1:0));if(confirmed)assert.equal(ref.current,null);else assert(ref.current);}
  disposeStaticResourceDocument(ref.current);
 }else{assert.deepEqual(effects,[],'No preview/document mutation before exact-byte admission');if(mode==='dirty-after-hash')assert.equal(disposed.length,1);}
 return{mode,effects,disposed:disposed.length};
}
const cases=['valid','existing-tab','wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mapping','dirty-before','dirty-during-read','dirty-after-hash','retired-owner','retired-document','retired-project','unmounted','replace-image','close-success','close-cancel'].map(mode=>({id:mode,run:()=>scenario(mode)}));

cases.push({id:'strict-receipt-and-image-metadata',async run(){
 const changes=[r=>r.sessionId='player:other',r=>r.resolved.path='../x.png',r=>r.resolved.path='assets/x.svg',r=>r.resolved.contentSha256='0'.repeat(64),r=>r.bytes=67108865,r=>r.assetKind='font',r=>r.mapping=null,r=>r.mapping.catalog.path='../x.json',r=>r.mapping.manifestSha256='BAD',r=>r.scope='CAUSAL',r=>r.pointer=1,r=>r.target.role='font'];
 for(const mutate of changes){const r=verification();mutate(r);assert.throws(()=>admitFrameImageSourceReceipt(r,target,'player:fixture'),/PROTOCOL/u);}
 for(const mutate of [v=>v.image.width=0,v=>v.image.width=4097,v=>v.image.height=.5,v=>v.image.height=4097,v=>v.image.mime='image/jpeg',v=>v.image.extra=1,v=>v.data=Array.from({length:v.bytes})]){const v=receipt();mutate(v);await assert.rejects(prepareFrameImageResourceDocument(v,target,verification(),()=>true),/PROTOCOL/u);}
 return{receiptControls:changes.length,imageControls:7};
} });

await runEngineGate('R17','r17-studio-ai-delivery/1','frame-image-resource-document','ACTUAL_WORKBENCH_FUNCTION_WITH_CONTROLLED_BYTES',cases,[process.argv[1],source,pngPath,'studio/electron/renderer/static-resource-document.ts','studio/electron/renderer/frame-image-resource-document.ts','docs/design/R17-FRAME-IMAGE-SOURCE-v1.json']);
