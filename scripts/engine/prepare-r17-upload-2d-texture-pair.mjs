import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createSpriteProject} from './sprite-project-fixture.ts';
import {createNativePlayerPackagePreparer} from '../../studio/workspace/player-build-service.ts';
import {hashFile,readJson} from './evidence.ts';
import {modelPng} from '../fixtures/model-png.ts';
import {walk} from '../r10/architecture-inventory.ts';
const contractPath=resolve('docs/testing/R17-UPLOAD-2D-TEXTURE-PAIR-v1.json'),contract=readJson(contractPath);
const base=resolve('artifacts/engine-functional/r17-upload-2d-texture-pair');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'fixtures-')),binary=resolve('target/debug/ai-game-player.exe');
const prepare=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const dependencies=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const common=[contractPath,process.argv[1],process.execPath,binary,'package.json','package-lock.json',...Object.keys(dependencies.metafile.inputs)].map(p=>resolve(p));
const rows=[];
for(const preset of contract.presets){
 const f=createSpriteProject(out,preset.id);assert.equal(f.manifest.version,'game-project/9');
 f.manifest.version='game-project/10';f.manifest.ui={version:'native-ui-catalog/5',source:'ui/r17-upload-catalog.json'};
 mkdirSync(join(f.root,'ui'),{recursive:true});
 f.put(f.manifest.ui.source,{version:'native-ui-catalog/5',entry:'ui:upload',documents:[{id:'ui:upload',source:'ui/r17-upload.ui.json',bindings:[],stateBindings:[]}]});
 f.put('ui/r17-upload.ui.json',{version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'replacement'},nodes:[{id:'upload-status',parent:null,kind:'panel',text:'',anchors_min:[0,0],anchors_max:[0,0],offsets:[8,8,24,24],visible:true,enabled:true,clip_children:false,text_style:null,image:null,fixed_list:null}]});
 const sprites=f.scene.objects.filter(o=>o.components.some(c=>c.type==='render:sprite2d'));assert.equal(sprites.length,64);
 let resources=readJson(join(f.root,'assets/resources.json')).resources.filter(r=>r.id==='image:r15-atlas');
 if(preset.id==='texture-64'){
  resources=Array.from({length:64},(_,i)=>{
   const path=`assets/texture-${i}.png`,bytes=modelPng(256,255,256,[i*3,255-i*3,64],(x,y)=>[(x+i*3)%256,(y+i*7)%256,(x+y+i*11)%256]);
   writeFileSync(join(f.root,path),bytes);return{id:`image:r17-${i}`,kind:'image',projectPath:path,sourceHash:hashFile(join(f.root,path))};
  });
  for(const[i,sprite]of sprites.entries()){
   const c=sprite.components.find(c=>c.type==='render:sprite2d');c.data.texture=resources[i].id;c.data.atlasRegion=c.data.atlasRegion.split(',').map(v=>Number(v)*4).join(',');
  }
 }
 f.put('assets/resources.json',{version:'native-resource-catalog/3',resources});f.put(f.manifest.scene,f.scene);f.put('scripts/runtime.json',f.manifest);
 f.put('scripts/sprites.ts',`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
ctx.writeField('fixture:sprite-0','instance:sprite2d','/tint',ctx.tick%2?'#ff0000ff':'#ffffffff');
ctx.writeField('fixture:sprite-1','instance:transform2d','/rotation',ctx.tick%2?10:0);
}});`);
 const project=readJson(join(f.root,'project.aigame.json')),name=`R17 upload ${preset.id}`;
 const compiled=prepare(f.root,{id:project.id,name,version:'1'},f.manifest.scene,project.engine.version);
 assert.equal(readJson(join(f.root,'scripts/runtime.json')).version,'game-project/10');
 const packagePath=join(f.root,'observer.player.json');writeFileSync(packagePath,JSON.stringify(compiled.payload,null,2)+'\n');
 const expectedResources=resources.map(r=>({path:r.projectPath,sha256:r.sourceHash,kind:'standalone-texture-payload',payloadBytes:preset.width*preset.height*4}));
 const hashes=Object.fromEntries([...new Set([...common,...walk(f.root)])].map(p=>[resolve(p),hashFile(p)]));
 const fixture={identity:'r17-upload-2d-texture-fixture/1',preset,root:f.root,package:packagePath,migration:{from:'game-project/9',to:'game-project/10',scope:'FRESH_PRIVATE_COPY_ONLY'},expectedResources,hashes,qualification:'NOT_RUN',formalAdmission:false};
 const fixturePath=join(out,preset.id+'.fixture.json');writeFileSync(fixturePath,JSON.stringify(fixture,null,2)+'\n');
 const profile=readJson('docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json');
 profile.identity=`r17-upload-${preset.id}-pair/1`;profile.fixture=fixturePath;profile.preset=preset;profile.contract=contractPath;
 profile.readiness={...profile.readiness,windowTitle:name,resources:expectedResources,dynamicPayload:'spriteInstances'};delete profile.readiness.models;
 profile.method=contract.construction;profile.priorEpoch=contract.parent;delete profile.identityCorrection;delete profile.windowCorrection;delete profile.routingCorrection;
 const profilePath=join(out,preset.id+'.profile.json');writeFileSync(profilePath,JSON.stringify(profile,null,2)+'\n');
 rows.push({id:preset.id,fixture:fixturePath,profile:profilePath,fixtureSha256:hashFile(fixturePath),profileSha256:hashFile(profilePath)});
}
const manifest=join(out,'fixtures.json');writeFileSync(manifest,JSON.stringify({identity:contract.identity,contract:{path:contractPath,sha256:hashFile(contractPath)},presets:rows,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({manifest,presets:rows}));
