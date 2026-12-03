import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {build} from 'esbuild';
import {ProjectManager} from '../../studio/project/project-manager.ts';
import {nativeBuiltinComponents} from '../../studio/compiler/native-project-contract.ts';
import {createNativePlayerPackagePreparer} from '../../studio/workspace/player-build-service.ts';
import {modelPng} from '../fixtures/model-png.ts';
import {readGlbContainer} from '../../studio/model/model-glb-container.ts';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const contract='docs/design/R17-SCENE-RESOURCE-CONTEXT-v1.json',base=resolve('artifacts/engine-functional/r17-scene-resource-context');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'fixture-'));
const glbPath='artifacts/engine-functional/r17-static-upload-events/gpu-61884-1791884425254177800/mesh.glb';
const nativeAudit='artifacts/engine-functional/r17-static-upload-events/native-audit-vypru4wp/audit.json';
const glbBytes=readFileSync(glbPath),binary=resolve('target/debug/ai-game-player.exe');
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'manager'),engineVersion:'0.4.0-preview.1'});
const prepare=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const jobs=[];
for(const extension of ['glb']){
 const {root}=manager.createProject({parentDirectory:out,directoryName:extension,name:'Static mesh '+extension,preset:'empty-3d',initializeGit:false});manager.closeProject();
 const put=(path,value)=>{mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),typeof value==='string'||Buffer.isBuffer(value)?value:JSON.stringify(value,null,2)+'\n');};
 const manifest=readJson(join(root,'scripts/runtime.json')),builtins=['core:transform3d','render:camera3d','render:mesh3d','render:material'];
 const descriptors=nativeBuiltinComponents(builtins,'game-project/10');
 const component=type=>({id:'instance:'+type.split(':')[1],type,enabled:true,data:Object.fromEntries(descriptors.find(d=>d.type===type).fields.map(f=>[f.name,structuredClone(f.default)]))});
 const object=(id,order)=>({id,name:id,parentId:null,enabled:true,visible:true,order,components:[component('core:transform3d')]});
 const camera=object('fixture:camera',0);camera.components[0].data.position={x:0,y:0,z:5};camera.components.push(component('render:camera3d'));camera.components[1].data.clearColor='#10151b';
 const objects=[camera],resources=[];
 for(let i=0;i<5;i++){
  const path=`assets/mesh-${i}.${extension}`;let bytes;
  if(extension==='obj')bytes=Buffer.from(`# mesh ${i}\nv -0.7 -0.7 0\nv 0.7 -0.7 0\nv 0 0.7 0\nf 1 2 3\n`);
  else{
   const parsed=readGlbContainer(glbBytes),doc=parsed.document;doc.asset.extras={fixtureVariant:i};const json=Buffer.from(JSON.stringify(doc)),padded=Buffer.alloc(Math.ceil(json.length/4)*4,32);json.copy(padded);const bin=Buffer.from(parsed.binary);bytes=Buffer.alloc(28+padded.length+bin.length);bytes.write('glTF');bytes.writeUInt32LE(2,4);bytes.writeUInt32LE(bytes.length,8);bytes.writeUInt32LE(padded.length,12);bytes.write('JSON',16);padded.copy(bytes,20);bytes.writeUInt32LE(bin.length,20+padded.length);bytes.write('BIN\0',24+padded.length);bin.copy(bytes,28+padded.length);
  }
  put(path,bytes);resources.push({id:`mesh:static-${i}`,kind:'mesh',projectPath:path,sourceHash:hashFile(join(root,path))});
  const mesh=object(`fixture:mesh-${i}`,i+1);mesh.components.push(component('render:mesh3d'),component('render:material'));mesh.components[0].data.position={x:(i-2)*.5,y:0,z:0};mesh.components[0].data.scale={x:.3,y:.3,z:.3};mesh.components[1].data.mesh=`mesh:static-${i}`;objects.push(mesh);
 }
 const scene={schemaVersion:'2.0.0-alpha.1',id:'scene:static-mesh-'+extension,name:'Static mesh '+extension,space:'3d',objects};
 Object.assign(manifest,{version:'game-project/10',rendering:{version:'native-scene-render/1'},builtin_components:builtins,registry:'capabilities/components.json',modules:[{id:'fixture:module',source:'scripts/static-mesh.ts'}],systems:[{id:'fixture:system',module:'fixture:module',export:'update',object_namespace:'fixture',writable:objects.slice(1).flatMap(o=>['instance:mesh3d','instance:material','instance:transform3d'].map(component=>({object:o.id,component})))}],input_actions:{},seed:1710,prefabs:[],resource_catalog:'assets/resources.json'});
 put('assets/normal.png',modelPng(4,255,4,[128,128,255]));resources.push({id:'image:normal',kind:'image',projectPath:'assets/normal.png',sourceHash:hashFile(join(root,'assets/normal.png'))});
 manifest.ui={version:'native-ui-catalog/5',source:'ui/catalog.json'};
 put('ui/main.ui.json',{version:'native-ui-document/2',font:{face:'font:noto-sans-sc',missingFace:'reject',missingGlyph:'replacement'},nodes:[{id:'format',parent:null,kind:'label',text:'Static mesh '+extension,anchors_min:[0,0],anchors_max:[0,0],offsets:[0,0,200,32],visible:true,enabled:true,clip_children:false,text_style:{size:16,align:'left'},image:null,fixed_list:null}]});
 put('ui/catalog.json',{version:'native-ui-catalog/5',entry:'ui:format',documents:[{id:'ui:format',source:'ui/main.ui.json',bindings:[],stateBindings:[]}]});
 put(manifest.scene,scene);put('scripts/runtime.json',manifest);put('assets/resources.json',{version:'native-resource-catalog/3',resources});put('capabilities/components.json',{schemaVersion:'2.0.0-alpha.1',components:[]});put('input/actions.json',{schemaVersion:'2.0.0-alpha.1',actions:[]});
 put('scripts/static-mesh.ts',`import{defineSystem}from'@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){for(let i=0;i<5;i++){const object='fixture:mesh-'+i;ctx.writeField(object,'instance:transform3d','/position/y',(ctx.tick%60)/100);ctx.writeField(object,'instance:material','/roughness',(ctx.tick%10)/10);ctx.writeField(object,'instance:material','/normalTexture',Math.floor((ctx.tick+i)/5)%2?'image:normal':'');}}});`);

 const project=readJson(join(root,'project.aigame.json'));const prepared=prepare(root,{id:project.id,name:project.name,version:'mesh-open'},project.entry.scene,project.engine.version);
 const source=prepared.payload.runtime.native.source_index.entries.find(e=>e.path===manifest.scene);assert(source);assert.equal(source.sourceSha256,hashFile(join(root,manifest.scene)));assert.equal(source.sceneId,scene.id);
 const packagePath=join(root,'mesh.player.json');writeFileSync(packagePath,JSON.stringify(prepared.payload)+'\n');
 jobs.push({id:extension,root,extension,source,resources,package:packagePath,hashes:Object.fromEntries(walk(root).filter(p=>!p.split(/[\\/]/u).includes('.aigame')).map(p=>[p,hashFile(p)]))});
}
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const record=join(out,'fixture.json'),hashes=Object.fromEntries([...new Set([process.argv[1],contract,'docs/design/R17-MESH-UPLOAD-SAMPLING-v2.json',glbPath,nativeAudit,binary,...Object.keys(deps.metafile.inputs),...jobs.flatMap(j=>[j.package,...Object.keys(j.hashes)])])].map(p=>[p,hashFile(p)]));
writeFileSync(record,JSON.stringify({identity:'r17-mesh-upload-events-fixture/1',status:'COMPILED_NOT_WINDOW_VERIFIED',jobs,hashes,qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');console.log(JSON.stringify({record,jobs:jobs.map(j=>j.id)}));
