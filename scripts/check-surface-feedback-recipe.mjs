import assert from 'node:assert/strict';
import {traceSurfaces,feedbackState,emitFeedback,clearFeedback,applyDamage,sampleDestruction,feedbackAnchor} from '../sdk/game-sdk/recipes/surface-feedback.ts';
const box={target:'neutral:panel',surface:'alloy',min:[-1,-1,-6],max:[1,1,-4]};
assert.deepEqual(traceSurfaces([0,0,0],[0,0,-2],[box]),{target:'neutral:panel',surface:'alloy',distance:4,point:[0,0,-4],normal:[0,0,1]});
assert.equal(traceSurfaces([3,0,0],[0,0,-1],[box]),null);
assert.equal(traceSurfaces([0,0,-5],[0,0,-1],[box]).distance,1);
const tri={target:'neutral:ground',surface:'soil',min:[-2,-.01,-2],max:[2,.01,2],triangles:[[[-2,0,-2],[2,0,-2],[0,0,2]]]};
assert.equal(traceSurfaces([0,2,0],[0,-1,0],[tri]).distance,2);
assert.throws(()=>traceSurfaces([0,0,0],[0,0,0],[box]),/DIRECTION_INVALID/);
const state=feedbackState(),writes=[],audio=[],c={tick:9,writeField:(...a)=>writes.push(a),controlAudio:r=>audio.push(r)};
const responses={alloy:{layers:[{slots:['neutral:spark-a','neutral:spark-b'],scale:[1,1,1],orient:true}],voices:[{object:'neutral:audio',voice:'neutral:voice',clip:'neutral:clip'}]}};
const hit={target:'neutral:panel',surface:'alloy',point:[1,2,3],normal:[0,0,1],distance:5};
for(let i=0;i<3;i++)emitFeedback(c,state,responses,hit);
assert.equal(state.emitted,2);assert.equal(state.omitted,1);assert.equal(audio.length,1);
c.tick++;emitFeedback(c,state,responses,hit);assert.equal(state.emitted,3);
assert.equal(writes.filter(w=>w[2]==='/startTick'&&w[3]===10).length,2);
clearFeedback(c,state,responses);assert.equal(writes.filter(w=>w[2]==='/startTick'&&w[3]===-1).length,2);assert.equal(audio.at(-1).control.op,'stop');assert.deepEqual(state.last,{});
const target={hp:10,maxHp:10,phase:'intact',age:4};assert.equal(applyDamage(target,4),'damaged');assert.equal(applyDamage(target,6),'destroyed');assert.equal(applyDamage(target,6),'none');assert.equal(target.hp,0);assert.throws(()=>applyDamage(target,NaN),/DAMAGE_INVALID/);
const profile={settleTicks:48,sinkTicks:240,depth:8,pitch:12,roll:18,burnTicks:120,smokeFadeTick:108,smokeStopTick:168};
let previous=sampleDestruction(0,profile);
for(let age=1;age<=320;age++){
  const frame=sampleDestruction(age,profile);
  assert(frame.sink>=previous.sink&&frame.fire<=previous.fire&&frame.smoke<=previous.smoke);
  assert(frame.offset[1]<=previous.offset[1]&&frame.offset[1]>=-8);
  assert(Math.abs(frame.offset[1]-previous.offset[1])<.051);
  assert(Math.abs(frame.fire-previous.fire)<.013);
  previous=frame;
}
assert.equal(sampleDestruction(287,profile).visible,true);assert.equal(sampleDestruction(288,profile).visible,false);
assert.equal(sampleDestruction(120,profile).fire,0);assert.equal(sampleDestruction(168,profile).smoke,0);
assert.throws(()=>sampleDestruction(-1,profile),/TIMELINE_INVALID/);
assert.throws(()=>sampleDestruction(1,{...profile,smokeStopTick:400}),/TIMELINE_INVALID/);
assert.throws(()=>feedbackAnchor([NaN,0,0],[0,0,0],[0,0,0]),/ANCHOR_INVALID/);
// Three rotations together distinguish native Rz*Ry*Rx from the reverse order.
const anchor=feedbackAnchor([4,5,6],[90,90,90],[1,2,3]);
assert(anchor.every((v,i)=>Math.abs(v-[7,7,5][i])<1e-8));
assert.deepEqual(feedbackAnchor([4,5,6],[0,0,0],[1,2,3]),[5,7,9]);
console.log(JSON.stringify({status:'passed',cases:['nearest hit and nonunit direction','miss','inside box','authored triangle','invalid direction','same-tick bounded slots','next-tick reuse','audio single command per voice','cancel all slots','one-shot damage transitions','invalid damage','continuous monotonic destruction','finite lifetime and retirement','invalid timeline rejected','transformed attachment matches native rotation order'],gameIdsInRecipe:false}));
