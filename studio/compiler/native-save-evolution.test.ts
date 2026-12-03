import assert from 'node:assert/strict';
import test from 'node:test';
import {compileSaveEvolution} from './native-save-evolution.ts';
import {validNativeSaveEvolution} from '../contracts/native-save-evolution.ts';
import type {NativeGameFlow} from '../contracts/native-game-flow.ts';
const from={version:'native-save-identity/1',release:'release:one',scene_id:'scene:one',scene_key:null,source_revision:'a'.repeat(64),schema_hash:'b'.repeat(64),resources:'c'.repeat(64)};
const policy=()=>({version:'native-save-evolution/1',release:'release:two',mode:'progress-resume/1',accepts:[{from:{...from},target_scene:null,value:{op:'old',path:[]} as unknown}]});
void test('explicit compatibility accepts bounded structural rules, rejects unknown or ambiguous policy',()=>{
 assert(validNativeSaveEvolution(policy()));
 for(const mutate of [(v:ReturnType<typeof policy>)=>v.accepts.push(v.accepts[0]),(v:ReturnType<typeof policy>)=>v.release='release:one',(v:ReturnType<typeof policy>)=>v.accepts[0].from.source_revision='a',
  (v:ReturnType<typeof policy>)=>v.accepts[0].value={op:'eval',code:'throw Error()'},(v:ReturnType<typeof policy>)=>v.accepts[0].value={op:'item',path:[]},
  (v:ReturnType<typeof policy>)=>v.accepts[0].value={op:'old',path:['__proto__']},(v:ReturnType<typeof policy>)=>v.accepts[0].value={op:'literal',value:'x'.repeat(8193)},
  (v:ReturnType<typeof policy>)=>v.accepts[0].value={op:'literal',value:null},(v:ReturnType<typeof policy>)=>{Object.assign(v.accepts[0].from,{unexpected:true});}]) {
   const v=policy();mutate(v);assert.equal(validNativeSaveEvolution(v),false);
 }
 assert(!validNativeSaveEvolution(null));
});
void test('compiler requires structured progress, mailbox2 and offline Application route; absence stays absent',()=>{
 const flow={version:'native-game-flow/2',schema:'game:progress',system:'system:flow',fields:{}} as NativeGameFlow;
 assert.equal(compileSaveEvolution(undefined,undefined,undefined,undefined),undefined);
 assert.throws(()=>compileSaveEvolution(null,flow,'native-persistence-mailbox/2',undefined),/Expected explicit/);
 for(const args of [[undefined,'native-persistence-mailbox/2',undefined],[flow,'native-persistence-mailbox/1',undefined],[flow,'native-persistence-mailbox/2',{}]] as const)
  assert.throws(()=>compileSaveEvolution(policy(),args[0],args[1],args[2]),/structured game progress/);
 const raw=policy(),compiled=compileSaveEvolution(raw,flow,'native-persistence-mailbox/2',undefined)!;
 assert.deepEqual(compiled,raw);raw.release='release:changed';assert.equal(compiled.release,'release:two');
});
