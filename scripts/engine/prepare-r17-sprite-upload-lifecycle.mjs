import assert from 'node:assert/strict';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createSpriteProject} from './sprite-project-fixture.ts';
import {createNativePlayerPackagePreparer} from '../../studio/workspace/player-build-service.ts';
import {hashFile} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const base=resolve('artifacts/engine-functional/r17-sprite-upload-events');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'lifecycle-fixture-')),fixture=createSpriteProject(out,'original');
const runtime={...fixture.manifest,persistence:'native-persistence-mailbox/2',input_actions:{'fixture:command':'number'}};
fixture.put('scripts/runtime.json',runtime);
fixture.put('scripts/sprites.ts',`import {defineSystem} from '@aigame/sdk';export const update=defineSystem({onFixedUpdate(ctx){
ctx.writeField('fixture:sprite-0','instance:sprite2d','/tint',ctx.tick%2?'#ff0000ff':'#ffffffff');
ctx.writeField('fixture:sprite-1','instance:transform2d','/rotation',ctx.tick%2?10:0);
const command=ctx.readInput('fixture:command')||0;
if(command===1)ctx.requestScene('scene:alternate');
if(command===2)ctx.requestScene('scene:entry');
if(command===3)ctx.requestScene('scene:broken');
}});`);
const alternate=structuredClone(fixture.scene);
for(const object of alternate.objects)for(const c of object.components)if(c.type==='render:sprite2d')c.data.tint='#00ffffff';
fixture.put('scenes/alternate.game.json',alternate);
fixture.put('scripts/alternate.json',{...runtime,scene:'scenes/alternate.game.json'});
fixture.put('scripts/broken.ts',`import {defineSystem} from '@aigame/sdk';throw new Error('candidate-rejected-before-commit');export const update=defineSystem({onFixedUpdate(){}});`);
fixture.put('scripts/broken.json',{...runtime,modules:[{id:'fixture:module',source:'scripts/broken.ts'}]});
fixture.put('scripts/scenes.json',{version:'native-scene-catalog/1',scenes:{'scene:entry':{manifest:'scripts/runtime.json'},'scene:alternate':{manifest:'scripts/alternate.json'},'scene:broken':{manifest:'scripts/broken.json'}}});
const changedRoot=join(out,'changed');cpSync(fixture.root,changedRoot,{recursive:true});
writeFileSync(join(changedRoot,'scenes/alternate.game.json'),JSON.stringify(alternate,null,2)+'\n \n');
const binary=resolve('target/debug/ai-game-player.exe');
const prepare=createNativePlayerPackagePreparer({imageInspectorExecutable:binary,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
const packages=[];
for(const root of [fixture.root,changedRoot]){
 const manifest=JSON.parse(readFileSync(join(root,'project.aigame.json'),'utf8'));
 const prepared=prepare(root,{id:manifest.id,name:manifest.name,version:'upload-lifecycle'},manifest.entry.scene,manifest.engine.version);
 const index=prepared.payload.runtime.native.source_index;
 assert.equal(index.entries.length,4);assert.equal(new Set(index.entries.map(e=>e.sceneId)).size,1);
 for(const e of index.entries)assert.equal(e.sourceSha256,hashFile(join(root,e.path)));
 const pkg=join(root,'upload.player.json');writeFileSync(pkg,JSON.stringify(prepared.payload)+'\n');
 // Preserve the ordinary compiler output. This separately addressed negative
 // transport fixture damages only the dormant candidate's executable syntax.
 const negative=structuredClone(prepared.payload);
 negative.runtime.native.scene_catalog['scene:broken'].native.program.modules[0].code='invalid ( javascript';
 const negativePackage=join(root,'invalid-candidate.player.json');writeFileSync(negativePackage,JSON.stringify(negative)+'\n');
 packages.push({root,package:pkg,negativePackage,index});
}
const a=structuredClone(JSON.parse(readFileSync(packages[0].package,'utf8'))),b=structuredClone(JSON.parse(readFileSync(packages[1].package,'utf8')));
assert.notEqual(a.runtime.native.source_index.entries[1].sourceSha256,b.runtime.native.source_index.entries[1].sourceSha256);
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const hashes=Object.fromEntries([...new Set([process.argv[1],binary,...Object.keys(deps.metafile.inputs),...packages.flatMap(p=>walk(p.root))])].map(p=>[p,hashFile(p)]));
const record=join(out,'fixture.json');writeFileSync(record,JSON.stringify({identity:'r17-sprite-upload-lifecycle-fixture/1',packages,binary,hashes,scope:'Ordinary compiler64-sprite catalog plus separately addressed invalid-candidate transport variants; only scene:broken native module code is damaged in those variants. Equal Scene IDs/distinct source selectors; separate whitespace-changed source project for stale save rejection. No claim that the compiler emitted invalid JavaScript.'},null,2)+'\n');
console.log(JSON.stringify({record,sha256:hashFile(record)}));
