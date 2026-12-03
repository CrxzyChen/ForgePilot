import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {verifyMeshSourceDocument} from '../../studio/electron/renderer/mesh-source-document.ts';
import {runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx',helper='studio/electron/renderer/mesh-source-document.ts';
const ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let selected;
function visit(n){if(ts.isVariableDeclaration(n)&&ts.isIdentifier(n.name)&&n.name.text==='openFile')selected=n;ts.forEachChild(n,visit);}visit(ast);assert(selected);
const code=ts.transpileModule('const '+selected.getText(ast)+';globalThis.openFile=openFile;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
const path='scenes/main.game.json',hash=s=>createHash('sha256').update(s).digest('hex');
const scene=()=>({schemaVersion:'2.0.0-alpha.1',id:'scene:fixture',space:'3d',objects:[{id:'object:fixture',components:[{id:'mesh:fixture',type:'render:mesh3d',data:{}},{id:'material:fixture',type:'render:material',data:{}}]}]});
function fixture(s=scene()){const text=JSON.stringify(s);return{value:{path,source:text,hash:hash(text)},target:{format:'native-player-mesh-upload-source-target/1',kind:'component',source:{format:'native-scene-source-address/1',path,sceneId:'scene:fixture',sourceSha256:hash(text),selection:null,sourceRevision:1},objectId:'object:fixture',componentId:'mesh:fixture',componentType:'render:mesh3d'}};}
const cases=[];
cases.push({id:'exact-source-sha-and-both-component-memberships',async run(){for(const type of ['mesh','material']){const f=fixture();if(type==='material'){f.target.componentId='material:fixture';f.target.componentType='render:material';}assert(await verifyMeshSourceDocument(f.value,f.target,()=>true));}return{components:2};}});
for(const mode of ['wrong-bytes','wrong-receipt-hash','wrong-path','wrong-schema','wrong-scene','missing-object','duplicate-object','missing-component','duplicate-component','wrong-type','array-data','null-data','invalid-json','one-over-budget'])cases.push({id:mode,async run(){
 const s=scene();if(mode==='wrong-schema')s.schemaVersion='old';if(mode==='wrong-scene')s.id='scene:other';if(mode==='missing-object')s.objects=[];if(mode==='duplicate-object')s.objects.push(structuredClone(s.objects[0]));
 if(mode==='missing-component')s.objects[0].components=[];if(mode==='duplicate-component')s.objects[0].components.push(structuredClone(s.objects[0].components[0]));if(mode==='wrong-type')s.objects[0].components[0].type='render:material';if(mode==='array-data')s.objects[0].components[0].data=[];if(mode==='null-data')s.objects[0].components[0].data=null;
 const f=fixture(s);if(mode==='wrong-bytes')f.value.source+=' ';if(mode==='wrong-receipt-hash')f.value.hash='0'.repeat(64);if(mode==='wrong-path')f.value.path='scenes/other.game.json';
 if(mode==='invalid-json'||mode==='one-over-budget'){f.value.source=mode==='invalid-json'?'{':f.value.source+' '.repeat(4194305-Buffer.byteLength(f.value.source));f.value.hash=f.target.source.sourceSha256=hash(f.value.source);}
 await assert.rejects(verifyMeshSourceDocument(f.value,f.target,()=>true));return{rejected:true};
}});
cases.push({id:'exact-four-mib-scene',async run(){const f=fixture();f.value.source+=' '.repeat(4194304-Buffer.byteLength(f.value.source));f.value.hash=f.target.source.sourceSha256=hash(f.value.source);assert(await verifyMeshSourceDocument(f.value,f.target,()=>true));return{exactBytes:4194304};}});
cases.push({id:'hash-await-detached-source-target-and-retirement',async run(){
 const ast=ts.transpileModule(readFileSync(helper,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 for(const retired of [false,true]){let release,current=true;const context={exports:{},structuredClone,TextEncoder,crypto:{subtle:{digest:async(...args)=>{const digest=await webcrypto.subtle.digest(...args);await new Promise(r=>release=r);return digest;}}}};vm.createContext(context);vm.runInContext(ast,context);const f=fixture(),pending=context.exports.verifyMeshSourceDocument(f.value,f.target,()=>current);while(!release)await new Promise(r=>setImmediate(r));f.value.source='{}';f.target.componentId='changed';if(retired)current=false;release();assert.equal(await pending,!retired);}return{detached:true,retiredAfterHashRejected:true};
}});
for(const mode of ['valid','dirty-before','dirty-during-read','dirty-after-hash','owner-after-read','owner-after-hash','document-after-read','document-after-hash','detached-target'])cases.push({id:'actual-workbench-open-'+mode,async run(){
 const f=fixture();let owner=true,generation=true,buffer,release;const effects=[];
 if(mode==='dirty-before')buffer={source:'draft',savedSource:'saved'};
 const context={structuredClone,window:{aiGameStudio:{workspace:{readText:()=>new Promise(r=>release=r)}}},documentKind:()=> 'scene-3d',unwrap:v=>v,
 documentSession:{generation:()=>1,isCurrent:()=>generation,getSnapshot:()=>({buffers:buffer?{[path]:buffer}:{}}),updateDocuments:()=>effects.push('tab'),activateDocument:()=>effects.push('activate')},
 verifyMeshSourceDocument:async(...args)=>{const value=await verifyMeshSourceDocument(...args);if(mode==='dirty-after-hash')buffer={source:'late draft',savedSource:'saved'};if(mode==='owner-after-hash')owner=false;if(mode==='document-after-hash')generation=false;return value;},setSceneDocuments:()=>effects.push('scene'),selectEntity:id=>effects.push(['select',id]),setUploadNavigation:t=>effects.push(['focus',t.componentId])};
 vm.createContext(context);vm.runInContext(code,context);const pending=context.openFile({path,kind:'scene'},{target:f.target,isCurrent:()=>owner});assert(release);
 if(mode==='dirty-during-read')buffer={source:'draft',savedSource:'saved'};if(mode==='owner-after-read')owner=false;if(mode==='document-after-read')generation=false;if(mode==='detached-target')f.target.componentId='changed';
 const rejects=mode.startsWith('dirty'),checked=rejects?assert.rejects(pending,/PLAYER_(?:MESH_)?UPLOAD_SOURCE_DIRTY/u):pending;release(f.value);await checked;
 if(mode==='valid'||mode==='detached-target'){assert.deepEqual(effects,['scene','tab','activate',['select','object:fixture'],['focus','mesh:fixture']]);}else assert.deepEqual(effects,[]);
 return{mode,noStaleInstallation:mode!=='valid'&&mode!=='detached-target'};
}});
await runEngineGate('R17','r17-studio-ai-delivery/1','mesh-source-document','EXACT_TEXT_AND_WORKBENCH_NAVIGATION',cases,[process.argv[1],source,helper,'docs/design/R17-MESH-UPLOAD-WORKBENCH-v1.json']);
