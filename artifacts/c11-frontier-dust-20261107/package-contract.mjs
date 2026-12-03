import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
export function selectedPackageContract(root,payload){
 const project=read(join(root,'project.aigame.json')),runtime=read(join(root,'scripts/runtime.json'));
 assert.equal(project.id,'local:game-7f6be94fca');
 assert.equal(runtime.version,'game-project/10');
 assert.equal(runtime.rendering.version,'native-scene-render/1');
 assert.equal(runtime.audio.version,'native-scene-audio/2');
 const scene=read(join(root,runtime.scene));
 const contract={root,projectId:project.id,sceneId:scene.id,manifestVersion:runtime.version,systemIds:runtime.systems.map(s=>s.id),inputActions:runtime.input_actions};
 if(payload)validatePackage(payload,contract);
 return contract;
}
export function validatePackage(payload,contract){
 assert.equal(payload.kind,'ai-game-studio/player-package');
 assert.equal(payload.sdkVersion,'game-sdk/2');
 assert.equal(payload.project.id,contract.projectId);
 assert.equal(payload.scene.id,contract.sceneId);
 const native=payload.runtime.native;
 assert(['native-player/15','native-player/16'].includes(native.version));
 assert.equal(native.program.audio.version,'native-audio-controls/2');
 assert.deepEqual(native.program.systems.map(s=>s.id),contract.systemIds);
 assert.deepEqual(native.program.input_actions,contract.inputActions);
 return {projectId:payload.project.id,sdkVersion:payload.sdkVersion,nativeVersion:native.version,audioVersion:native.program.audio.version,sceneId:payload.scene.id,sourceRevision:native.program.project_revision};
}
