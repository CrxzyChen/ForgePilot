import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {disposeStaticResourceDocument} from '../../studio/electron/renderer/static-resource-document.ts';
import {prepareControllerResourceDocument} from '../../studio/electron/renderer/controller-resource-document.ts';
import {runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx',ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const selected={};function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&['openControllerUploadResource','closeDocuments'].includes(node.name.text))selected[node.name.text]=node;ts.forEachChild(node,visit);}visit(ast);
const code=Object.entries(selected).map(([name,node])=>ts.transpileModule('const '+node.getText(ast)+';globalThis.'+name+'='+name+';',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText).join('\n');assert.equal(Object.keys(selected).length,2);
const pngPath='artifacts/engine-functional/r17-static-upload-events/gpu-61884-1791884425254177800/inputs/image-v1.png',png=readFileSync(pngPath),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const target={format:'native-player-controller-upload-source-target/1',role:'controller',resource:{path:'animations/controller.json',contentSha256:hash(png)}};
const verification=()=>({format:'native-player-controller-upload-source-verification/1',sessionId:'player:fixture',target:structuredClone(target),resolved:{...target.resource},bytes:png.length,assetKind:'json',mapping:null,scope:'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'});
const receipt=()=>{const {sessionId:_,...r}=verification();return {...r,format:'controller-upload-resource/1',data:Uint8Array.from(png)};};
async function scenario(mode){
 let release,owner=true,generation=true,buffer,document,documents=mode==='existing-tab'?[{path:target.resource.path,kind:'code',pinned:true,title:'existing'}]:[];const confirmed=mode!=='close-cancel';const effects=[],disposed=[];
 const life={current:{alive:true,root:'D:/controlled/project'}},ref={current:null};
 if(mode==='replace-image')ref.current={target,display:'image',preview:URL.createObjectURL(new Blob(['previous']))};
 if(mode==='dirty-before')buffer={source:'draft',savedSource:'saved'};
 const context={workspace:{root:'D:/controlled/project'},window:{confirm:()=>confirmed,aiGameStudio:{workspace:{controllerUploadResource:()=>new Promise(r=>{release=r;})}}},unwrap:v=>v,
  staticResourceLife:life,staticResourceRef:ref,
  documentSession:{generation:()=>1,isCurrent:()=>generation,getSnapshot:()=>({buffers:buffer?{[target.resource.path]:buffer}:{}}),updateDocuments:f=>{documents=f(documents);effects.push('documents');},activateDocument:path=>effects.push(['activate',path]),close:()=>confirmed},
  setStaticResourceDocument:v=>{document=v;effects.push('preview');},setStaticResourcePaths:()=>effects.push('paths'),
  prepareControllerResourceDocument:async(...args)=>{const result=await prepareControllerResourceDocument(...args);if(mode==='dirty-after-hash')buffer={source:'late draft',savedSource:'saved'};return result;},
  disposeStaticResourceDocument:v=>{if(v)disposed.push(v.preview);disposeStaticResourceDocument(v);},
  modelClient:{current:null},setModelHistory:()=>{},setDocumentTabMenu:()=>{}};
 vm.createContext(context);vm.runInContext(code,context);
 const pending=context.openControllerUploadResource(target,verification(),()=>owner);
 if(mode==='dirty-before'){await assert.rejects(pending,/STATIC_UPLOAD_RESOURCE_DIRTY/u);assert(!release);assert.deepEqual(effects,[]);return{mode,noRead:true,noMutation:true};}
 assert(release);const value=receipt();
 if(mode==='wrong-bytes')value.data[0]^=1;
 if(mode==='wrong-length')value.bytes++;
 if(mode==='wrong-family')value.assetKind='image';
 if(mode==='wrong-target')value.target.resource.path='assets/other.png';
 if(mode==='wrong-mapping')value.mapping={manifestSha256:'a'.repeat(64),catalog:{path:'a.json',sha256:'b'.repeat(64)}};
 if(mode==='dirty-during-read')buffer={source:'draft',savedSource:'saved'};
 if(mode==='retired-owner')owner=false;
 if(mode==='retired-document')generation=false;
 if(mode==='retired-project')life.current.root='D:/controlled/other';
 if(mode==='unmounted')life.current.alive=false;
 const rejects=['wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mapping','dirty-during-read','dirty-after-hash'].includes(mode);
 const checked=rejects?assert.rejects(pending,/(?:STATIC_UPLOAD_RESOURCE_DIRTY|CONTROLLER_UPLOAD_RESOURCE_HASH|PLAYER_CONTROLLER_UPLOAD_SOURCE_PROTOCOL)/u):pending;
 release(value);await checked;
 if(['valid','existing-tab','replace-image','close-success','close-cancel'].includes(mode)){
  assert.equal(document.contentSha256,target.resource.contentSha256);assert.equal(document.projectRoot,'D:/controlled/project');assert.equal(documents[0].kind,'resource');assert(effects.some(e=>Array.isArray(e)&&e[0]==='activate'));
  assert.equal(document.display,'hex');assert.equal(document.preview.split('  ')[1].slice(0,5),'89 50');
  if(mode==='existing-tab')assert.equal(documents[0].pinned,true);
  if(mode==='replace-image')assert.equal(disposed.length,1);
  if(mode.startsWith('close-')){const before=disposed.length;context.closeDocuments([target.resource.path]);assert.equal(disposed.length,before+(confirmed?1:0));if(confirmed)assert.equal(ref.current,null);else assert(ref.current);}
  disposeStaticResourceDocument(ref.current);
 }else{assert.deepEqual(effects,[],'No preview/document mutation before exact-byte admission');if(mode==='dirty-after-hash')assert.equal(disposed.length,1);}
 return{mode,effects,disposed:disposed.length};
}
const cases=['valid','existing-tab','wrong-bytes','wrong-length','wrong-family','wrong-target','wrong-mapping','dirty-before','dirty-during-read','dirty-after-hash','retired-owner','retired-document','retired-project','unmounted','replace-image','close-success','close-cancel'].map(mode=>({id:mode,run:()=>scenario(mode)}));
cases.push({id:'bounded-json-obj-text-and-glb-hex-actual-byte-digest',async run(){for(const extension of ['json','obj','glb']){const data=Buffer.alloc(70000,32),mesh=extension!=='json',t={format:'native-player-controller-upload-source-target/1',role:mesh?'mesh':'controller',resource:mesh?{id:'mesh:fixture',contentSha256:hash(data)}:{path:'animations/file.json',contentSha256:hash(data)}},r={...verification(),target:t,resolved:{path:'assets/file.'+extension,contentSha256:hash(data)},bytes:data.length,assetKind:mesh?'mesh':'json',mapping:mesh?{manifestSha256:'a'.repeat(64),catalog:{path:'assets/resources.json',sha256:'b'.repeat(64)}}:null,scope:mesh?'CURRENT_CATALOG_MAPPING_AND_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION':'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF'};if(!mesh)r.resolved.path=t.resource.path;const {sessionId:_,...rest}=r,v={...rest,format:'controller-upload-resource/1',data};const prepared=await prepareControllerResourceDocument(v,t,r,()=>true);assert.equal(prepared.display,extension==='glb'?'hex':'text');assert(prepared.truncated);assert(prepared.preview.length<=65536);assert.equal(prepared.contentSha256,hash(data));if(mesh){const changed=structuredClone(v);changed.mapping.catalog.sha256='c'.repeat(64);await assert.rejects(prepareControllerResourceDocument(changed,t,r,()=>true),/PROTOCOL/u);}}return{textBytes:65536,hexBytes:256,mappingRechecked:true};}});

await runEngineGate('R17','r17-studio-ai-delivery/1','controller-resource-document','ACTUAL_WORKBENCH_FUNCTION_WITH_CONTROLLED_BYTES',cases,[process.argv[1],source,pngPath,'studio/electron/renderer/static-resource-document.ts','studio/electron/renderer/controller-resource-document.ts','docs/design/R17-CONTROLLER-UPLOAD-WORKBENCH-v1.json']);
