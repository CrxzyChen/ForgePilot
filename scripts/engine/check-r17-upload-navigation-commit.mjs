import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {readJson,runEngineGate} from './evidence.ts';
const source='studio/electron/renderer/Workbench.tsx';
const ast=ts.createSourceFile(source,readFileSync(source,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let selected;
function visit(node){if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&node.name.text==='openFile'){assert(!selected);selected=node;}ts.forEachChild(node,visit);}visit(ast);assert(selected);
const code=ts.transpileModule('const '+selected.getText(ast)+';globalThis.openFile=openFile;',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const fixturePath='artifacts/engine-functional/r17-sprite-upload-events/lifecycle-fixture-VHJIlA/fixture.json',fixture=readJson(fixturePath),scenePath=fixture.packages[0].root+'/scenes/main.game.json',raw=readFileSync(scenePath,'utf8');
const address=fixture.packages[0].index.entries.find(e=>e.selection===null),target={format:'native-player-upload-source-target/1',source:{format:'native-scene-source-address/1',...address,sourceRevision:'a'.repeat(64)},objectId:'fixture:sprite-0',componentId:'instance:sprite2d',field:'tint'};
async function scenario(mode){
 let release,current=true,generation=true,buffer,documents=mode==='generic-existing-tab'?[{path:address.path,kind:'code',title:'existing',pinned:true}]:[],sceneDocuments={};const effects=[];
 const context={window:{aiGameStudio:{workspace:{readText:()=>new Promise(r=>{release=r;})}}},documentKind:()=>mode==='generic-existing-tab'?'code':'scene-2d',unwrap:v=>v,
  documentSession:{generation:()=>1,isCurrent:()=>generation,getSnapshot:()=>({buffers:buffer?{[address.path]:buffer}:{}}),updateDocuments:f=>{documents=f(documents);effects.push('documents');},activateDocument:p=>effects.push(['activate',p]),installRead:()=>effects.push('installRead')},
  setSceneDocuments:f=>{sceneDocuments=f(sceneDocuments);effects.push('scene');},selectEntity:id=>effects.push(['select',id]),setUploadNavigation:t=>effects.push(['focus',t]),guarded:async f=>f()};
 vm.createContext(context);vm.runInContext(code,context);
 const pending=context.openFile({path:address.path,kind:mode==='generic-existing-tab'?'code':'scene'},{target,isCurrent:()=>current});assert(release);
 if(mode==='retired-owner')current=false;if(mode==='retired-document')generation=false;
 if(mode==='dirty-during-read')buffer={source:'new user draft',savedSource:raw};
 const checked=['stale-bytes','dirty-during-read'].includes(mode)?assert.rejects(pending,new RegExp(mode==='stale-bytes'?'PLAYER_UPLOAD_SOURCE_STALE':'PLAYER_UPLOAD_SOURCE_DIRTY')):pending;
 release({path:address.path,source:raw,hash:mode==='stale-bytes'?'0'.repeat(64):address.sourceSha256});await checked;
 if(['valid','generic-existing-tab'].includes(mode)){
  assert.equal(sceneDocuments[address.path].id,address.sceneId);assert(effects.some(e=>Array.isArray(e)&&e[0]==='select'&&e[1]===target.objectId));assert(effects.some(e=>Array.isArray(e)&&e[0]==='focus'&&e[1]===target));assert.equal(documents[0].kind,'scene-2d');assert(!effects.includes('installRead'));if(mode==='generic-existing-tab')assert.equal(documents[0].pinned,true);
 }else assert.deepEqual(effects,[],'No document/scene/selection mutation before admission');
 return{mode,effects:JSON.parse(JSON.stringify(effects)),noFileWrites:true};
}
await runEngineGate('R17','r17-studio-ai-delivery/1','upload-navigation-commit','ACTUAL_WORKBENCH_FUNCTION_WITH_CONTROLLED_READ',
 ['valid','stale-bytes','retired-owner','retired-document','dirty-during-read','generic-existing-tab'].map(mode=>({id:mode,run:()=>scenario(mode)})),
 [process.argv[1],source,fixturePath,scenePath,'docs/design/R17-UPLOAD-SOURCE-NAVIGATION-v1.json']);
