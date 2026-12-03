import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,statSync,utimesSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {nativeDefinitionWork,prepareNativeProjectDefinition,prepareNativeSessionDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const contract='docs/design/R17-NATIVE-SCENE-SOURCE-CAPTURE-v1.json';
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson(fixturePath),base=resolve('artifacts/engine-functional/r17-native-scene-source-capture');
mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),observations=[];
const backend={imageInspectorExecutable:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const inputs=new Set([process.argv[1],contract,fixturePath,process.execPath,'package-lock.json',...Object.values(backend)]);
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
for(const path of Object.keys(deps.metafile.inputs))inputs.add(path);
const projects=fixture.presets.map(seed=>{
 const root=join(out,seed.preset);mkdirSync(root);
 for(const[path,hash]of Object.entries(seed.sourceHashes)){
  const source=join(seed.root,path);assert.equal(hashFile(source),hash);inputs.add(source);
  const target=join(root,path);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);
 }
 return {...seed,root};
});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const prepare=(project,manifest)=>prepareNativeProjectDefinition(project.root,manifest,backend);
const cached=project=>prepareNativeSessionDefinition(project.root,undefined,undefined,backend);
const expected=(path,bytes)=>({format:'native-scene-source/1',sceneId:JSON.parse(bytes).id,path,sourceSha256:digest(bytes)});
const flush=()=>writeFileSync(raw,JSON.stringify({scope:'COMPILER_SOURCE_CAPTURE_ONLY',observations},null,2)+'\n');flush();
const cases=[{id:'three-admitted-raw-source-fixtures',run(){
 for(const project of projects){
  const definition=prepare(project),path=definition.scenePath,bytes=readFileSync(join(project.root,path));
  assert.deepEqual(definition.sceneSource,expected(path,bytes));assert.equal(definition.sceneSource.sceneId,definition.scene.id);
  for(const[file,hash]of Object.entries(project.sourceHashes))assert.equal(hashFile(join(project.root,file)),hash);
  observations.push({id:'raw',preset:project.preset,expected:expected(path,bytes),actual:definition.sceneSource});flush();
 }
 return {fixtures:3,sourceUnchanged:true};
}},{id:'raw-whitespace-fidelity-and-revision',run(){
 const project=projects[0],before=prepare(project),file=join(project.root,before.scenePath),bytes=readFileSync(file),info=statSync(file);
 assert.deepEqual(before.sceneSource,expected(before.scenePath,bytes));
 try{
  const changed=Buffer.concat([bytes,Buffer.from(' \n')]);writeFileSync(file,changed);
  const after=prepare(project);assert.deepEqual(after.scene,before.scene);assert.deepEqual(after.sceneSource,expected(before.scenePath,changed));
  assert.notEqual(after.sceneSource.sourceSha256,before.sceneSource.sourceSha256);assert.notEqual(after.command.project_revision,before.command.project_revision);
  observations.push({id:'whitespace',before:before.sceneSource,after:after.sceneSource,semanticSceneUnchanged:true});flush();
 }finally{writeFileSync(file,bytes);utimesSync(file,info.atime,info.mtime);}
 assert.deepEqual(prepare(project).sceneSource,before.sceneSource);return{rawBytesPreserved:true,restored:true};
}},{id:'distinct-manifests-same-scene-id',run(){
 const project=projects[1],entry=prepare(project),bytes=readFileSync(join(project.root,entry.scenePath));
 assert.deepEqual(entry.sceneSource,expected(entry.scenePath,bytes));
 const manifest=readJson(join(project.root,'scripts/runtime.json')),path='scenes/source-alias.game.json',manifestPath='scripts/source-alias.json';
 const alternate=Buffer.concat([bytes,Buffer.from('  \n')]);
 writeFileSync(join(project.root,path),alternate);writeFileSync(join(project.root,manifestPath),JSON.stringify({...manifest,scene:path})+'\n');
 const selected=prepare(project,manifestPath);assert.equal(selected.scene.id,entry.scene.id);
 assert.deepEqual(selected.sceneSource,expected(path,alternate));assert.notEqual(selected.sceneSource.sourceSha256,entry.sceneSource.sourceSha256);
 assert.deepEqual(prepare(project).sceneSource,entry.sceneSource);
 observations.push({id:'alias',entry:entry.sceneSource,selected: selected.sceneSource});flush();return{distinctSourcesWithSameSceneId:true};
}},{id:'ownership-cache-and-content-invalidation',run(){
 const project=projects[2],a=prepare(project),b=prepare(project),file=join(project.root,b.scenePath),bytes=readFileSync(file),info=statSync(file);
 assert.deepEqual(a.sceneSource,expected(b.scenePath,bytes));a.sceneSource.path='mutated.json';assert.deepEqual(b.sceneSource,expected(b.scenePath,bytes));
 const first=cached(project),work=nativeDefinitionWork(),second=cached(project);
 assert.equal(first,second);assert(Object.isFrozen(first.sceneSource));assert.equal(nativeDefinitionWork().loads,work.loads);
 assert.equal(nativeDefinitionWork().hits,work.hits+1);assert(nativeDefinitionWork().chargedBytes<=8388608&&nativeDefinitionWork().entries<=4);
 const scene=JSON.parse(bytes),ui=scene.objects.flatMap(o=>o.components).find(c=>c.id==='fixture:ui-state');
 assert(ui?.data.text.length);ui.data.text=ui.data.text.slice(0,-1)+(ui.data.text.endsWith('9')?'8':'9');
 const changed=Buffer.from(JSON.stringify(scene,null,2)+'\n');assert.equal(changed.length,bytes.length);
 try{
  writeFileSync(file,changed);utimesSync(file,info.atime,info.mtime);
  const after=cached(project);assert.notEqual(after,first);assert.deepEqual(after.sceneSource,expected(b.scenePath,changed));
  assert.notEqual(after.command.project_revision,first.command.project_revision);
  observations.push({id:'cache',before:first.sceneSource,after:after.sceneSource,sameLength:true,restoredMtime:true,work:nativeDefinitionWork()});flush();
 }finally{writeFileSync(file,bytes);utimesSync(file,info.atime,info.mtime);}
 assert.deepEqual(cached(project).sceneSource,expected(b.scenePath,bytes));
 assert(nativeDefinitionWork().chargedBytes<=8388608&&nativeDefinitionWork().entries<=4);
 return{publicDetached:true,sessionFrozen:true,contentInvalidation:true,originalCapacity:true};
}}];
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','native-scene-source-capture',process.argv.includes('--baseline')?'BASELINE':'COMPILER_SOURCE_CAPTURE_ONLY',cases,[...inputs],()=>[raw]);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,qualification:'NOT_RUN'}));
