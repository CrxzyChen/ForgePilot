import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {controllerSha} from './controller-project-resource-fixture.ts';
import {modelPng} from '../fixtures/model-png.ts';
import {nativeControllerGlbCorners} from '../../studio/resource-validation/native-controller-glb-corners.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {hashFile} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const mode=process.argv[2];assert(['scalar','texture0','texture1'].includes(mode));
const base=resolve('artifacts/engine-functional/r17-controller-texture-window');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'fixture-')),f=createControllerProjectFixture(out);
function textureGlb(original,variant){
 const n=original.readUInt32LE(12),doc=JSON.parse(original.subarray(20,20+n).toString('utf8'));
 assert.equal(original.toString('ascii',24+n,28+n),'BIN\0');
 let binary=original.subarray(28+n,28+n+doc.buffers[0].byteLength);
 const append=(bytes)=>{binary=Buffer.concat([binary,Buffer.alloc((4-binary.length%4)%4)]);const offset=binary.length;binary=Buffer.concat([binary,bytes]);doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:bytes.length});return doc.bufferViews.length-1;};
 const primitive=doc.meshes[0].primitives[0],count=doc.accessors[primitive.attributes.POSITION].count;
 const tangents=Buffer.alloc(count*16);for(let i=0;i<count;i++){tangents.writeFloatLE(1,i*16);tangents.writeFloatLE(1,i*16+12);}
 const view=append(tangents);primitive.attributes.TANGENT=doc.accessors.length;doc.accessors.push({bufferView:view,componentType:5126,count,type:'VEC4'});
 const png=modelPng(4,255,4,[128,128,255],(x,y)=>[128+x*8,variant?64+y*8:128+y*8,255]);
 doc.images=[{bufferView:append(png),mimeType:'image/png'}];doc.samplers=[{magFilter:9729,minFilter:9987,wrapS:10497,wrapT:10497}];doc.textures=[{source:0,sampler:0}];
 const m=doc.materials[primitive.material];m.extras={...m.extras,forgepilotPbr:{version:1}};
 m.pbrMetallicRoughness.baseColorTexture={index:0};m.pbrMetallicRoughness.metallicRoughnessTexture={index:0};
 m.normalTexture={index:0};m.occlusionTexture={index:0};m.emissiveTexture={index:0};m.emissiveFactor=[0.1,0.1,0.1];
 doc.buffers[0].byteLength=binary.length;binary=Buffer.concat([binary,Buffer.alloc((4-binary.length%4)%4)]);
 let text=Buffer.from(JSON.stringify(doc));text=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]);
 const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+text.length+binary.length,8);header.writeUInt32LE(text.length,12);header.write('JSON',16);
 const tail=Buffer.alloc(8);tail.writeUInt32LE(binary.length);tail.write('BIN\0',4);
 return Buffer.concat([header,text,tail,binary]);
}
const changes=[];
if(mode!=='scalar'){
 const resources=JSON.parse(readFileSync(join(f.root,'assets/resources.json'),'utf8'));
 // Modify only fresh authored resources and their explicit hash closure.
 const replacements=new Map();
 for(const part of f.base.parts){
  const resource=f.definition.resources.find(r=>r.id===part.resource);assert(resource);
  const path=join(f.root,resource.projectPath),old=readFileSync(path),bytes=textureGlb(old,mode==='texture1');
  assert.deepEqual(nativeControllerGlbCorners(bytes),nativeControllerGlbCorners(old));
  const oldHash=hashFile(path),newHash=controllerSha(bytes);writeFileSync(path,bytes);replacements.set(oldHash,newHash);part.sourceHash=newHash;
  changes.push({resource:part.resource,path:resource.projectPath,oldHash,newHash});
 }
 const replace=(v)=>typeof v==='string'?(replacements.get(v)??v):Array.isArray(v)?v.map(replace):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,replace(x)])):v;
 f.put('assets/resources.json',replace(resources));
 const baseText=JSON.stringify(f.base,null,2)+'\n';f.put('animations/controller-base.json',baseText);
 f.document.base.hash=controllerSha(baseText);f.document.runtimeSource.deformations.morph.baseSourceHash=controllerSha(baseText);
 const text=JSON.stringify(f.document,null,2)+'\n';f.put('animations/controllers.json',text);f.manifest.animation.controllerHash=controllerSha(text);f.put('scripts/runtime.json',f.manifest);
}
const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:controller-texture',name:'Controller texture window',version:'1'},f.manifest.scene,'functional-r17');
const path=join(f.root,'texture.player.json');writeFileSync(path,JSON.stringify(compiled.payload,null,2)+'\n');
assert.equal(f.manifest.version,'game-project/9');assert.equal(compiled.payload.runtime.native.controller.catalog.parts.length,4);
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[...Object.keys(deps.metafile.inputs),...walk(f.root),'docs/design/R17-CONTROLLER-TEXTURE-WINDOW-v1.json','package.json','package-lock.json'];
const record=join(out,'fixture.json');writeFileSync(record,JSON.stringify({identity:'r17-controller-texture-fixture/1',status:'COMPILED_NOT_WINDOW_VERIFIED',mode,root:f.root,package:path,changes,hashes:Object.fromEntries(inputs.map(p=>[p,hashFile(p)])),qualification:'NOT_RUN',formalAdmission:false},null,2)+'\n');
console.log(JSON.stringify({record,package:path,mode}));
