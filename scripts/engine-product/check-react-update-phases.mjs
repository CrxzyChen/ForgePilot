import assert from 'node:assert/strict';
import {createReactUpdatePhases} from './react-update-phases.ts';
let at=0;const p=createReactUpdatePhases(['root','child'],()=>at);
assert.equal(p.enter('root'),undefined);p.leave(undefined);p.begin();const root=p.enter('root');at=2;const child=p.enter('child');at=5;p.leave(child);at=7;p.leave(root);const r=p.end();
assert.deepEqual(r.rows.root,{calls:1,totalMs:7,selfMs:4,maxMs:7});assert.deepEqual(r.rows.child,{calls:1,totalMs:3,selfMs:3,maxMs:3});assert.equal(r.rootMs,7);assert.equal(r.calls,2);assert.equal(r.roots,1);
let controls=0;
for(const run of [
 ()=>createReactUpdatePhases(['x','x']),
 ()=>{const q=createReactUpdatePhases(['x']);q.begin();q.begin();},
 ()=>{const q=createReactUpdatePhases(['x']);q.begin();q.enter('foreign');},
 ()=>{const q=createReactUpdatePhases(['x']);q.begin();q.enter('x');q.end();},
 ()=>{const q=createReactUpdatePhases(['x']);q.begin();const a=q.enter('x');q.enter('x');q.leave(a);},
 ()=>{let t=2;const q=createReactUpdatePhases(['x'],()=>t);q.begin();const a=q.enter('x');t=1;q.leave(a);},
 ()=>{const q=createReactUpdatePhases(['x'],()=>NaN);q.begin();q.enter('x');},
 ()=>p.begin(),
]){assert.throws(run);controls++;}
console.log(JSON.stringify({status:'PASS',nestedConservation:true,negativeControls:controls}));
