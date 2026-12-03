import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {prepareStaticResourceDocument,disposeStaticResourceDocument} from '../../studio/electron/renderer/static-resource-document.ts';
import {runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx',ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const selected={};function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&['openStaticUploadResource','closeDocuments'].includes(node.name.text))selected[node.name.text]=node;ts.forEachChild(node,visit);}visit(ast);
const code=Object.entries(selected).map(([name,node])=>ts.transpileModule('const '+node.getText(ast)+';globalThis.'+name+'='+name+';',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText).join('\n');assert.equal(Object.keys(selected).length,2);
const pngPath='artifacts/engine-functional/r17-static-upload-events/gpu-61884-1791884425254177800/inputs/image-v1.png',png=readFileSync(pngPath),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const target={format:'native-player-static-upload-source-target/1',category:'static-texture',resource:{path:'assets/image.png',contentSha256:hash(png)}};
const receipt=()=>({format:'static-upload-resource/1',target:structuredClone(target),contentSha256:hash(png),bytes:png.length,assetKind:'image',data:Uint8Array.from(png),image:{mime:'image/png',width:4,height:4}});
async function scenario(mode){
 let release,owner=true,generation=true,buffer,document,documents=mode==='existing-tab'?[{path:target.resource.path,kind:'code',pinned:true,title:'existing'}]:[];const confirmed=mode!=='close-cancel';const effects=[],disposed=[];
 const life={current:{alive:true,root:'D:/controlled/project'}},ref={current:null};
 if(mode==='replace-image')ref.current={target,display:'image',preview:URL.createObjectURL(new Blob(['previous']))};
 if(mode==='dirty-before')buffer={source:'draft',savedSource:'saved'};
 const context={workspace:{root:'D:/controlled/project'},window:{confirm:()=>confirmed,aiGameStudio:{workspace:{staticUploadResource:()=>new Promise(r=>{release=r;})}}},unwrap:v=>v,
  staticResourceLife:life,staticResourceRef:ref,
  documentSession:{generation:()=>1,isCurrent:()=>generation,getSnapshot:()=>({buffers:buffer?{[target.resource.path]:buffer}:{}}),updateDocuments:f=>{documents=f(documents);effects.push('documents');},activateDocument:path=>effects.push(['activate',path]),close:()=>confirmed},
  setStaticResourceDocument:v=>{document=v;effects.push('preview');},setStaticResourcePaths:()=>effects.push('paths'),
  prepareStaticResourceDocument:async(...args)=>{const result=await prepareStaticResourceDocument(...args);if(mode==='dirty-after-hash')buffer={source:'late draft',savedSource:'saved'};return result;},
  disposeStaticResourceDocument:v=>{if(v)disposed.push(v.preview);disposeStaticResourceDocument(v);},
  modelClient:{current:null},setModelHistory:()=>{},setDocumentTabMenu:()=>{}};
 vm.createContext(context);vm.runInContext(code,context);
 const pending=context.openStaticUploadResource(target,()=>owner);
 if(mode==='dirty-before'){await assert.rejects(pending,/STATIC_UPLOAD_RESOURCE_DIRTY/u);assert(!release);assert.deepEqual(effects,[]);return{mode,noRead:true,noMutation:true};}
 assert(release);const value=receipt();
 if(mode==='wrong-bytes')value.data[0]^=1;
 if(mode==='wrong-length')value.bytes++;
 if(mode==='wrong-family')value.assetKind='mesh';
 if(mode==='wrong-target')value.target.resource.path='assets/other.png';
 if(mode==='wrong-mime')value.image.mime='image/jpeg';
 if(mode==='dirty-during-read')buffer={source:'draft',savedSource:'saved'};
 if(mode==='retired-owner')owner=false;
 if(mode==='retired-document')generation=false;
 if(mode==='retired-project')life.current.root='D:/controlled/other';
 if(mode==='unmounted')life.current.alive=false;
 const rejects=['wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mime','dirty-during-read','dirty-after-hash'].includes(mode);
 const checked=rejects?assert.rejects(pending,/STATIC_UPLOAD_RESOURCE_(?:HASH|PROTOCOL|DIRTY)/u):pending;
 release(value);await checked;
 if(['valid','existing-tab','replace-image','close-success','close-cancel'].includes(mode)){
  assert.equal(document.contentSha256,target.resource.contentSha256);assert.equal(document.projectRoot,'D:/controlled/project');assert.equal(documents[0].kind,'resource');assert(effects.some(e=>Array.isArray(e)&&e[0]==='activate'));
  assert.deepEqual(Buffer.from(await (await fetch(document.preview)).arrayBuffer()),png);
  if(mode==='existing-tab')assert.equal(documents[0].pinned,true);
  if(mode==='replace-image')assert.equal(disposed.length,1);
  if(mode.startsWith('close-')){const before=disposed.length;context.closeDocuments([target.resource.path]);assert.equal(disposed.length,before+(confirmed?1:0));if(confirmed)assert.equal(ref.current,null);else assert(ref.current);}
  disposeStaticResourceDocument(ref.current);
 }else{assert.deepEqual(effects,[],'No preview/document mutation before exact-byte admission');if(mode==='dirty-after-hash')assert.equal(disposed.length,1);}
 return{mode,effects,disposed:disposed.length};
}
const cases=['valid','existing-tab','wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mime','dirty-before','dirty-during-read','dirty-after-hash','retired-owner','retired-document','retired-project','unmounted','replace-image','close-success','close-cancel'].map(mode=>({id:mode,run:()=>scenario(mode)}));
cases.push({id:'bounded-obj-text-and-glb-hex-actual-byte-digest',async run(){for(const extension of ['obj','glb']){const data=Buffer.alloc(70000,32),t={...target,category:'static-mesh-vertices',resource:{path:'assets/file.'+extension,contentSha256:hash(data)}};const v={...receipt(),target:t,contentSha256:hash(data),bytes:data.length,data,assetKind:'mesh',image:null};const prepared=await prepareStaticResourceDocument(v,t,()=>true);assert.equal(prepared.display,extension==='obj'?'text':'hex');assert(prepared.truncated);assert(prepared.preview.length<=65536);assert.equal(prepared.contentSha256,hash(data));}return{textBytes:65536,hexBytes:256};}});
await runEngineGate('R17','r17-studio-ai-delivery/1','static-resource-document','ACTUAL_WORKBENCH_FUNCTION_WITH_CONTROLLED_BYTES',cases,[process.argv[1],source,pngPath,'studio/electron/renderer/static-resource-document.ts','docs/design/R17-STATIC-RESOURCE-OPEN-v1.json']);
