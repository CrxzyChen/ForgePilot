import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-preview-scene-selection-')),root=join(out,'project');
const source=resolve(process.argv[2]);
cpSync(source,root,{recursive:true,filter:p=>basename(p)!=='.aigame'});
const project=JSON.parse(readFileSync(join(root,'project.aigame.json'),'utf8'));
const backend={imageInspectorExecutable:resolve('target/release/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const ordinary=createNativePlayerPackagePreparer(backend),preview=createNativePlayerPackagePreparer(backend,true);
const args=[root,{id:project.id,name:project.name,version:'development'},'scenes/second.game.json',project.engine.version];
const report={status:'RUNNING',cases:[]},catalogPath=join(root,'scripts/scenes.json'),original=readFileSync(catalogPath);
function check(name,body){body();report.cases.push({name,status:'PASS'});}
try{
 check('ordinary-player-keeps-strict-entry',()=>assert.throws(()=>ordinary(...args),e=>e.code==='NATIVE_PLAYER_SCENE_CONFLICT'));
 check('preview-selects-exact-admitted-scene',()=>{const value=preview(...args);assert.equal(value.payload.scene.id,'fixture:second');assert.equal(value.payload.runtime.native.source_index.entries.find(e=>e.selection===null).path,args[2]);assert.deepEqual(readFileSync(catalogPath),original);});
 check('missing-preview-scene-rejected',()=>assert.throws(()=>preview(...[...args.slice(0,2),'scenes/missing.game.json',args[3]]),e=>e.code==='NATIVE_PREVIEW_SCENE_SELECTION'));
 check('ambiguous-preview-scene-rejected',()=>{const catalog=JSON.parse(original);catalog.scenes['fixture:duplicate']={manifest:'scripts/second.json'};writeFileSync(catalogPath,JSON.stringify(catalog));assert.throws(()=>preview(...args),e=>e.code==='NATIVE_PREVIEW_SCENE_SELECTION');});
 check('escaping-catalog-manifest-rejected',()=>{const catalog=JSON.parse(original);catalog.scenes['fixture:second'].manifest='../outside.json';writeFileSync(catalogPath,JSON.stringify(catalog));assert.throws(()=>preview(...args));});
 report.status='PASS';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,...report}));}
