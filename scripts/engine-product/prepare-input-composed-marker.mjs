import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve,join,relative,dirname} from 'node:path';
import {hashFile} from '../engine/evidence.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const parentPath=resolve(process.argv[2]),parent=read(parentPath);
assert.equal(parent.identity,'n08-studio-engine-profile-prepared/1');assert.equal(parent.profile.preset,'mixed');assert.equal(parent.profile.objects,1198);
for(const[p,h]of Object.entries({...parent.sourceHashes,...parent.artifactHashes,...parent.projectHashes}))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-composed-marker-prepared-')),root=join(out,'fixture'),files=[];
for(const file of Object.keys(parent.projectHashes)){
 const name=relative(parent.project,file);assert(!name.startsWith('..')&&!resolve(name).startsWith(root));
 const target=join(root,name);mkdirSync(dirname(target),{recursive:true});copyFileSync(file,target);files.push(target);
}
function put(name,value){const p=join(root,name);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,typeof value==='string'?value:JSON.stringify(value,null,2));if(!files.includes(p))files.push(p);}
const manifest=read(join(root,'scripts/runtime.json'));assert.equal(manifest.version,'game-project/10');
assert.equal(hashFile(join(root,'scripts/game-sdk.d.ts')),hashFile('sdk/game-sdk/game-sdk.d.ts'));
const scene=read(join(root,manifest.scene)),oldScene=structuredClone(scene);assert.equal(scene.objects.length,1198);
const marker=scene.objects.find(o=>o.id==='static:mesh-816'),camera=scene.objects.find(o=>o.id==='render:camera');assert(marker&&camera);
const transform=marker.components.find(c=>c.type==='core:transform3d').data;
assert.deepEqual(transform,{position:{x:1,y:0,z:19},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}});
assert.equal(scene.objects.filter(o=>o.components.some(c=>c.type==='core:transform3d'&&c.data.position.x===1&&c.data.position.y===0&&c.data.position.z===19)).length,1);
const cameraTransform=camera.components.find(c=>c.type==='core:transform3d').data;
assert.deepEqual(cameraTransform.position,{x:0,y:25,z:40});assert.deepEqual(cameraTransform.rotation,{x:-30,y:0,z:0});
const material=marker.components.find(c=>c.id==='instance:material');assert.equal(material.type,'render:material');material.data.color='#e7b85d';
const patchedBack=structuredClone(scene);patchedBack.objects.find(o=>o.id===marker.id).components.find(c=>c.id===material.id).data.color=oldScene.objects.find(o=>o.id===marker.id).components.find(c=>c.id===material.id).data.color;
assert.deepEqual(patchedBack,oldScene);
assert(!Object.hasOwn(manifest.input_actions,'render:marker'));manifest.input_actions['render:marker']='number';
manifest.modules.push({id:'module:input-feedback',source:'scripts/input-feedback.ts'});
manifest.systems.push({id:'system:input-feedback',module:'module:input-feedback',export:'update',object_namespace:null,writable:[{object:marker.id,component:material.id}]});
const actions=read(join(root,'input/actions.json'));actions.actions.push({id:'render:marker',name:'Input feedback marker',type:'number',bindings:['KeyD']});
put(manifest.scene,scene);put('scripts/runtime.json',manifest);put('input/actions.json',actions);
put('scripts/input-feedback.ts',`import {defineSystem} from '@aigame/sdk';
export const update=defineSystem({onFixedUpdate(ctx){
 const color=ctx.readInput('render:marker')?'#23a1e7':'#e7b85d';
 if(ctx.readField('static:mesh-816','instance:material','/color')!==color)
  ctx.writeField('static:mesh-816','instance:material','/color',color);
}});
`);
for(const file of files){const name=relative(root,file).replaceAll('\\','/');if(['scripts/runtime.json','input/actions.json',manifest.scene,'scripts/input-feedback.ts'].includes(name))continue;assert.equal(hashFile(file),parent.projectHashes[join(parent.project,relative(root,file))],file);}
const definition=prepareNativeProjectDefinition(root);assert.equal(definition.command.animation.bindings.length,32);assert.equal(definition.controllerResources.parts.length,4);
const dy=-25,dz=19.5-40,viewY=Math.sqrt(3)/2*dy-.5*dz,depth=-(.5*dy+Math.sqrt(3)/2*dz),cot=Math.sqrt(3);
const pixelAnchor=[(1+cot/depth/(1280/720))*640,(1-viewY*cot/depth)*360];assert(pixelAnchor.every(Number.isFinite));
const contract=resolve('docs/development/contracts/N08-INPUT-COMPOSED-MARKER-V2.json');
const prepared={...parent,project:root,inputCompanion:{identity:'n08-input-composed-marker/2',parent:parentPath,parentSha256:hashFile(parentPath),pixelAnchor,marker:marker.id,action:'render:marker',colors:['#e7b85d','#23a1e7'],objects:1198,actors:32,originalScriptsPreserved:true},
 sourceHashes:{...parent.sourceHashes,[parentPath]:hashFile(parentPath),[import.meta.filename]:hashFile(import.meta.filename),[contract]:hashFile(contract)},projectHashes:Object.fromEntries(files.map(p=>[p,hashFile(p)]))};
writeFileSync(join(out,'prepared.json'),JSON.stringify(prepared,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json'),inputCompanion:prepared.inputCompanion}));
