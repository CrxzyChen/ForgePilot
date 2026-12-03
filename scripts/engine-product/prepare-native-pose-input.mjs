import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createNativePlayerPackagePreparer } from '../../studio/workspace/player-build-service.ts';
import { hashFile } from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-pose-input-')),root=join(out,'project');
const base=JSON.parse(readFileSync('artifacts/engine-product/N08/studio-engine-profile-prepared-yFn6AX/prepared.json','utf8'));
for(const [path,hash]of Object.entries(base.projectHashes)){assert.equal(hashFile(path),hash);const target=join(root,path.slice(base.project.length+1));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);}
const read=p=>JSON.parse(readFileSync(join(root,p),'utf8')),put=(p,v)=>writeFileSync(join(root,p),typeof v==='string'?v:JSON.stringify(v));
const manifest=read('scripts/runtime.json'),scene=read(manifest.scene);
assert.equal(manifest.version,'game-project/10');assert.equal(scene.objects.length,1198);
const parts=scene.objects.filter(o=>o.parentId==='actor:0');assert.equal(parts.length,4);
for(const part of parts)part.components.find(c=>c.type==='render:material').data.color='#ff00ff';
manifest.input_actions['render:pose']='number';
manifest.systems.find(s=>s.id==='render:system').writable.push({object:'render:camera',component:'instance:t'});
assert(manifest.systems.find(s=>s.id==='render:system').writable.some(w=>w.object==='actor:0'&&w.component==='instance:deformation'));
const input=read('input/actions.json');input.actions.push({id:'render:pose',bindings:['KeyD']});put('input/actions.json',input);
const script=readFileSync(join(root,'scripts/render-animation.ts'),'utf8'),anchor='onFixedUpdate(ctx){';assert.equal(script.split(anchor).length,2);
put('scripts/render-animation.ts',script.replace(anchor,anchor+"\nconst posePosition=ctx.readField('actor:0','instance:t','/position') as {x:number,y:number,z:number};ctx.writeField('render:camera','instance:t','/position',{x:posePosition.x+10.5,y:posePosition.y+23,z:posePosition.z+44.5});const poseX=ctx.readInput('render:pose') ? 0.75 : -0.75;if(ctx.readField('actor:0','instance:deformation','/targetX')!==poseX)ctx.writeField('actor:0','instance:deformation','/targetX',poseX);\n"));
put(manifest.scene,scene);put('scripts/runtime.json',manifest);
const project=read('project.aigame.json'),binary=resolve('target/release/ai-game-player.exe');
const payload=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')})(root,{id:project.id,name:project.name,version:'development'},manifest.scene,project.engine.version).payload;
const packagePath=join(root,'pose-input.player.json');put('pose-input.player.json',payload);
const configuration=join(out,'configuration.json');writeFileSync(configuration,JSON.stringify({title:project.name,pixelAnchor:[640,360]}));
const hashes=Object.fromEntries([binary,packagePath,configuration,import.meta.filename,'docs/development/contracts/N08-POSE-INPUT-COMPANION.json','docs/development/contracts/N08-POSE-INPUT-ANCHOR.json','docs/development/contracts/N08-POSE-INPUT-CAMERA-FOLLOW.json','scripts/engine-product/calibrate-native-pose-input.py','scripts/engine/check-controller-input-pixel-window.py'].map(p=>[resolve(p),hashFile(p)]));
for(const entry of readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())){const path=join(entry.parentPath,entry.name);hashes[path]=hashFile(path);}
const binding={identity:'native-pose-input-companion/1',binary,package:packagePath,configuration,hashes,sourceFiles:base.projectHashes,modifiedSourceFiles:['scripts/runtime.json','scripts/render-animation.ts','input/actions.json',manifest.scene],qualification:'NOT_RUN'};
writeFileSync(join(out,'prepared.json'),JSON.stringify(binding,null,2));console.log(JSON.stringify({prepared:join(out,'prepared.json')}));
