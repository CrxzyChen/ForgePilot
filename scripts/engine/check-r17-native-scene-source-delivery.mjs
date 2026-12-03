import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createNativePlayerPackagePreparer,prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const baseline=process.argv.includes('--baseline');
const contract='docs/design/R17-NATIVE-SCENE-SOURCE-DELIVERY-v1.json';
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const oldFixturesPath='artifacts/r10-architecture/compiler-before/fixtures.json';
const preparedPath='artifacts/engine-functional/r17-mcp-build-phases/prepared-bxGOtt/prepared.json';
const fixture=readJson(fixturePath),oldFixtures=readJson(oldFixturesPath),prepared=readJson(preparedPath);
const inspectionPlayer=join(prepared.applicationRoot,'bin/ai-game-player.exe');assert.equal(hashFile(inspectionPlayer),prepared.hashes[inspectionPlayer]);
const player=baseline?inspectionPlayer:resolve('target/debug/ai-game-player.exe');
const backend={imageInspectorExecutable:inspectionPlayer,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const prepare=createNativePlayerPackagePreparer(backend);
const base=resolve('artifacts/engine-functional/r17-native-scene-source-delivery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),raw=join(out,'observations.json'),rows=[],artifacts=[raw];
const flush=()=>writeFileSync(raw,JSON.stringify({scope:'SOURCE_INDEX_COMPILER_AND_OFFLINE_ADMISSION',rows},null,2)+'\n');flush();
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],contract,fixturePath,oldFixturesPath,preparedPath,player,...Object.values(backend),process.execPath,...Object.keys(deps.metafile.inputs)]);
const projects=fixture.presets.map(seed=>{
 const root=join(out,seed.preset);mkdirSync(root);
 for(const[path,hash]of Object.entries(seed.sourceHashes)){
  const source=join(seed.root,path);assert.equal(hashFile(source),hash);inputs.add(source);
  const target=join(root,path);mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);
 }
 return {...seed,root};
});
for(const fixture of oldFixtures)for(const path of walk(fixture.root))inputs.add(path);
const entry=(selection,path,bytes)=>({selection,sceneId:JSON.parse(bytes).id,path,sourceSha256:createHash('sha256').update(bytes).digest('hex')});
const expected=(root,path='scenes/main.game.json')=>({format:'native-scene-source-index/1',entries:[entry(null,path,readFileSync(join(root,path)))]});
const compile=project=>{const m=readJson(join(project.root,'project.aigame.json'));return prepare(project.root,{id:m.id,name:m.name,version:'source-index-check'},m.entry.scene,m.engine.version);};
const cases=projects.map(project=>({id:project.preset+'/ordinary-compiler-index',run(){
 const compiled=compile(project),want=expected(project.root);
 assert.deepEqual(compiled.payload.runtime.native.source_index,want);
 for(const[path,hash]of Object.entries(project.sourceHashes))assert.equal(hashFile(join(project.root,path)),hash);
 const payload=join(out,project.preset+'-player.json');writeFileSync(payload,JSON.stringify(compiled.payload)+'\n');artifacts.push(payload);
 rows.push({id:'compiler',preset:project.preset,index:want,payload});flush();return{sourceUnchanged:true,entryCount:1};
}}));
cases.push({id:'catalog-aliases-are-not-scene-ids',run(){
 const project=projects[0],manifest=readJson(join(project.root,'scripts/runtime.json')),bytes=readFileSync(join(project.root,manifest.scene));
 // Verify the missing feature before preparing additional catalog files in the baseline.
 assert.deepEqual(compile(project).payload.runtime.native.source_index,expected(project.root,manifest.scene));
 const alternate=Buffer.concat([bytes,Buffer.from(' \n')]),path='scenes/alternate-source.game.json';
 writeFileSync(join(project.root,path),alternate);writeFileSync(join(project.root,'scripts/alternate-source.json'),JSON.stringify({...manifest,scene:path})+'\n');
 writeFileSync(join(project.root,'scripts/scenes.json'),JSON.stringify({version:'native-scene-catalog/1',scenes:{'scene:z-alias':{manifest:'scripts/runtime.json'},'scene:a-alternate':{manifest:'scripts/alternate-source.json'}}})+'\n');
 const result=compile(project),want={format:'native-scene-source-index/1',entries:[entry(null,manifest.scene,bytes),entry('scene:a-alternate',path,alternate),entry('scene:z-alias',manifest.scene,bytes)]};
 assert.deepEqual(result.payload.runtime.native.source_index,want);
 assert.equal(new Set(want.entries.map(r=>r.sceneId)).size,1);assert.equal(new Set(want.entries.map(r=>r.sourceSha256)).size,2);
 assert(Object.values(result.payload.runtime.native.scene_catalog).every(v=>!Object.hasOwn(v.native,'source_index')));
 const pkg=join(project.root,'source-index-catalog.player.json'),request=join(project.root,'source-index-catalog.request.json'),output=join(out,'catalog-address.json');
 writeFileSync(pkg,JSON.stringify(result.payload)+'\n');writeFileSync(request,JSON.stringify({ticks:0,observeSource:'native-scene-source-address/1'})+'\n');artifacts.push(pkg,request);
 const child=spawnSync(player,['--package',pkg,'--observe-runtime',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
 rows.push({id:'catalog-player',index:want,pkg,request,output,exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr});flush();
 assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);artifacts.push(output);
 const address=readJson(output).source_address;assert.match(address.sourceRevision,/^[a-f0-9]{64}$/u);
 assert.deepEqual(address,{format:'native-scene-source-address/1',...want.entries[0],sourceRevision:address.sourceRevision});
 rows.push({id:'aliases',index:want});flush();return{selectors:3,distinctSceneIds:1,distinctFiles:2};
}});
for(const fixture of oldFixtures)cases.push({id:fixture.preset+'/actual-offline-source-address',run(){
 const m=fixture.manifest,compiled=prepareNativePlayerPackage(fixture.root,{id:m.id,name:m.name,version:m.engine.projectFormat},m.entry.scene,m.engine.version);
 const index=expected(fixture.root,m.entry.scene);
 if(!baseline)assert.deepEqual(compiled.payload.runtime.native.source_index,index);
 compiled.payload.runtime.native.source_index=index;
 const dir=join(out,'offline-'+fixture.preset);mkdirSync(dir);const pkg=join(dir,'player.json'),request=join(dir,'request.json'),output=join(dir,'result.json');
 writeFileSync(pkg,JSON.stringify(compiled.payload)+'\n');writeFileSync(request,JSON.stringify({ticks:3,observeSource:'native-scene-source-address/1'})+'\n');artifacts.push(pkg,request);
 assert.equal(existsSync(join(dir,m.entry.scene)),false,'Original source must not be delivered at the package-relative address');
 const child=spawnSync(player,['--package',pkg,'--observe-runtime',output,'--request',request],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
 rows.push({id:'offline',preset:fixture.preset,index,exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr,pkg,request,output});flush();
 assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);artifacts.push(output);
 const result=readJson(output),address=result.source_address;assert.equal(result.tick,3);assert.match(address.sourceRevision,/^[a-f0-9]{64}$/u);
 assert.deepEqual(address,{format:'native-scene-source-address/1',...index.entries[0],sourceRevision:address.sourceRevision});
 return{actualPlayer:true,originalSourceNotDeliveredAtPackageRoot:true,metadataIsCompilerDeclared:true};
}});
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','native-scene-source-delivery',baseline?'BASELINE':'SOURCE_INDEX_COMPILER_AND_OFFLINE_ADMISSION',cases,[...inputs],()=>artifacts);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,qualification:'NOT_RUN'}));
