import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {describeRuntimeSdk,validateRuntimeSdkDescription} from './game-sdk-description.ts';
await test('navigation discovery advertises selected XY and shared avoidance without inventing delivery qualification',()=>{
 const root=mkdtempSync('work/navigation-discovery-');mkdirSync(join(root,'scripts'));
 for(const dimension of ['2d','3d'])for(const version of [1,2]){
  const manifest={version:'game-project/8',builtin_components:[],prefabs:[],scene:'scenes/main.game.json',registry:'capabilities/components.json',seed:7,modules:[],systems:[],input_actions:{},physics:{version:'native-scene-physics/1',dimension,gravity:dimension==='2d'?[0,0]:[0,0,0],capacity:16,layers:[{name:'default',collidesWith:['default']}]},navigation:{version:`native-scene-navigation/${version}`,source:'navigation/main.json'}};
  writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify(manifest));const d=describeRuntimeSdk(root);validateRuntimeSdkDescription(d);
  if(dimension==='2d'&&version===1){assert.equal(d.state,'invalid-configuration');continue;}
  assert.equal(d.state,'selection-checked');assert.equal(d.qualification,'NOT_EVALUATED');
  for(const name of ['ctx.navigate2d','ctx.cancelNavigation2d','ctx.readNavigation2d','ctx.updateNavigationObstacles2d','ctx.readNavigationMap2d'])assert.equal(d.operations.find(o=>o.name===name)?.state,version===2&&dimension==='2d'?'available':'requires-capability-selection',name);
  assert.equal(d.operations.find(o=>o.name==='ctx.readNavigationAvoidance')?.state,version===2?'available':'requires-capability-selection');
  assert.equal(d.operations.find(o=>o.name==='ctx.navigate')?.state,dimension==='3d'?'available':'requires-capability-selection');
 }
});
