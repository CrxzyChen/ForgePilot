import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createNativePlayerPackagePreparer} from '../../studio/workspace/player-build-service.ts';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const contractPath=resolve('docs/testing/R17-UPLOAD-CONTROLLER-MIXED-PAIR-v1.json'),contract=readJson(contractPath);
const base=resolve('artifacts/engine-functional/r17-upload-controller-mixed-pair');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'fixtures-')),binary=resolve('target/debug/ai-game-player.exe');
const controller=readJson(contract.controllerFixture),sprite=readJson(contract.spriteFixture);
const verifySources=fixture=>{const known=new Map(Object.entries(fixture.hashes).map(([p,h])=>[resolve(p),h]));for(const p of walk(fixture.root))assert.equal(hashFile(p),known.get(resolve(p)),p);};
verifySources(controller);verifySources(sprite);
const dependencies=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const common=[contractPath,contract.controllerFixture,contract.spriteFixture,'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json',process.argv[1],process.execPath,binary,'package.json','package-lock.json',...Object.keys(dependencies.metafile.inputs),...walk(controller.root),...walk(sprite.root)].map(p=>resolve(p));
const prepare=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const rows=[];
for(const preset of contract.presets){
 const root=join(out,preset.id);cpSync(controller.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const put=(path,value)=>{writeFileSync(join(root,path),typeof value==='string'?value:JSON.stringify(value,null,2)+'\n');};
 const manifest=readJson(join(root,'scripts/runtime.json')),scene=readJson(join(root,manifest.scene));assert.equal(manifest.version,'game-project/9');
 const oldObjects=structuredClone(scene.objects),oldControllerScript=readFileSync(join(root,'scripts/render-animation.ts'),'utf8');
 manifest.version='game-project/10';manifest.ui={version:'native-ui-catalog/5',source:'ui/r17-upload-catalog.json'};mkdirSync(join(root,'ui'),{recursive:true});
 put(manifest.ui.source,{version:'native-ui-catalog/5',entry:'ui:upload',documents:[{id:'ui:upload',source:'ui/r17-upload.ui.json',bindings:[],stateBindings:[]}]});
 put('ui/r17-upload.ui.json',{version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'replacement'},nodes:[{id:'upload-status',parent:null,kind:'panel',text:'',anchors_min:[0,0],anchors_max:[0,0],offsets:[8,8,24,24],visible:true,enabled:true,clip_children:false,text_style:null,image:null,fixed_list:null}]});
 const resources=readJson(join(root,manifest.resource_catalog));
 if(preset.sprites){
  const sm=readJson(join(sprite.root,'scripts/runtime.json')),ss=readJson(join(sprite.root,sm.scene));
  const convert=v=>JSON.parse(JSON.stringify(v).replaceAll('fixture:','mixed:'));
  scene.objects.push(...convert(ss.objects));scene.space='mixed';
  assert.equal(new Set(scene.objects.map(o=>o.id)).size,scene.objects.length);
  manifest.builtin_components=[...new Set([...manifest.builtin_components,'core:transform2d','render:camera2d','render:sprite2d'])];
  manifest.modules.push(...convert(sm.modules));manifest.systems.push(...convert(sm.systems).map(s=>({...s,object_namespace:'mixed'})));
  put('scripts/sprites.ts',readFileSync(join(sprite.root,'scripts/sprites.ts'),'utf8').replaceAll('fixture:','mixed:'));
  for(const r of readJson(join(sprite.root,sm.resource_catalog)).resources){assert(!resources.resources.some(v=>v.id===r.id));resources.resources.push(r);cpSync(join(sprite.root,r.projectPath),join(root,r.projectPath));}
 }
 assert.deepEqual(scene.objects.slice(0,oldObjects.length),oldObjects);assert.equal(readFileSync(join(root,'scripts/render-animation.ts'),'utf8'),oldControllerScript);
 assert.equal(scene.objects.filter(o=>o.id.startsWith('static:mesh-')).length,512);
 assert.equal(scene.objects.filter(o=>o.components.some(c=>c.type==='animation:controller')).length,32);
 assert.equal(scene.objects.filter(o=>o.components.some(c=>c.type==='render:sprite2d')).length,preset.sprites);
 put(manifest.resource_catalog,resources);put(manifest.scene,scene);put('scripts/runtime.json',manifest);
 const name=`R17 upload ${preset.id}`,compiled=prepare(root,{id:`fixture:r17-${preset.id}`,name,version:'1'},manifest.scene,'0.4.0-preview.1');
 const native=compiled.payload.runtime.native,catalog=native.controller.catalog;assert.equal(catalog.parts.length,4);
 const packagePath=join(root,'observer.player.json');writeFileSync(packagePath,JSON.stringify(compiled.payload,null,2)+'\n');
 const expectedResources=resources.resources.filter(r=>r.kind==='mesh'||r.kind==='image').map(r=>({path:r.projectPath,sha256:r.sourceHash,kind:r.kind==='mesh'?'mesh-static-payload':'standalone-texture-payload',payloadBytes:r.kind==='image'?16384:r.projectPath.endsWith('r15-cube.obj')?2176:0}));
 assert.equal(expectedResources.length,preset.sprites?6:5);
 const document=readJson(join(root,catalog.controllerPath));assert.equal(document.runtimeSource.bindings.length,32);
 const expectedController={resources:{controller:{path:catalog.controllerPath,sha256:catalog.controllerHash},base:{path:catalog.basePath,sha256:catalog.baseHash},parts:catalog.parts.map(p=>Object.fromEntries(['resource','sourceHash','skinId','animationPath','animationHash'].map(k=>[k,p[k]])))},instances:document.runtimeSource.bindings.map(b=>b.id),sceneId:scene.id};
 const hashes=Object.fromEntries([...new Set([...common,...walk(root)])].map(p=>[resolve(p),hashFile(p)]));
 const fixture={identity:'r17-upload-controller-mixed-fixture/1',preset,root,package:packagePath,migration:{from:'game-project/9',to:'game-project/10',source:controller.root,scope:'PRIVATE_COPY_ONLY'},expectedResources,expectedController,hashes,qualification:'NOT_RUN',formalAdmission:false};
 const fixturePath=join(out,preset.id+'.fixture.json');writeFileSync(fixturePath,JSON.stringify(fixture,null,2)+'\n');
 const profile=readJson('docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json');profile.identity=`r17-upload-${preset.id}-pair/1`;profile.fixture=fixturePath;profile.preset=preset;profile.contract=contractPath;
 profile.readiness={...profile.readiness,windowTitle:name,resources:expectedResources,dynamicPayloads:preset.sprites?['controller','spriteInstances']:['controller']};delete profile.readiness.models;
 profile.method=contract.construction;profile.priorEpoch=contract.parent;delete profile.identityCorrection;delete profile.windowCorrection;delete profile.routingCorrection;
 const profilePath=join(out,preset.id+'.profile.json');writeFileSync(profilePath,JSON.stringify(profile,null,2)+'\n');rows.push({id:preset.id,fixture:fixturePath,profile:profilePath,fixtureSha256:hashFile(fixturePath),profileSha256:hashFile(profilePath)});
}
const manifestPath=join(out,'fixtures.json');writeFileSync(manifestPath,JSON.stringify({identity:contract.identity,contract:{path:contractPath,sha256:hashFile(contractPath)},presets:rows,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');console.log(JSON.stringify({manifest:manifestPath,presets:rows}));
