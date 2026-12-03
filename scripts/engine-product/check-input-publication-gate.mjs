import assert from 'node:assert/strict';
import {inputPublicationGate} from './input-publication-gate.mjs';
const expected={sessionId:'session',generation:2,auditId:'audit',sequence:7,ackTick:100};
const sample={version:'n08-input-publication-gate/1',status:'running',sessionId:'session',generation:2,resourceError:null,
 commit:{sessionId:'session',generation:2,auditId:'audit',sequence:7,tick:101},renderTick:'101'};
const checks=[];
function check(name,mutate,expect){const value=structuredClone(sample);mutate(value);const before=structuredClone(value);if(typeof expect==='string')assert.throws(()=>inputPublicationGate(value,expected),new RegExp(expect));else assert.equal(inputPublicationGate(value,expected).ready,expect);assert.deepEqual(value,before);checks.push(name);}
check('ready-exact',()=>{},true);check('newer-published-frame',s=>s.renderTick='102',true);
check('uncommitted',s=>s.commit=null,false);check('prior-input',s=>s.commit.sequence=6,false);
check('unpublished',s=>s.renderTick=null,false);check('old-visible-frame',s=>s.renderTick='100',false);
check('missing-observer',s=>s.version='other','OBSERVER_MISSING');check('stopped',s=>s.status='paused','RUNTIME_STOPPED');
check('wrong-session',s=>s.sessionId='other','STALE_SESSION');check('wrong-generation',s=>s.generation=3,'STALE_SESSION');
check('resource-error',s=>s.resourceError='lost','RESOURCE_ERROR');
for(const key of ['sessionId','generation','auditId'])check('stale-commit-'+key,s=>s.commit[key]='other','STALE_COMMIT');
check('bad-sequence',s=>s.commit.sequence=NaN,'INVALID_COMMIT');check('bad-tick',s=>s.commit.tick=-1,'INVALID_COMMIT');
check('future-input',s=>s.commit.sequence=8,'UNEXPECTED_SEQUENCE');check('pre-ack-tick',s=>s.commit.tick=100,'INVALID_COMMIT_TICK');
for(const value of ['1e2','101.0','NaN','9007199254740992',101])check('invalid-render-'+value,s=>s.renderTick=value,'INVALID_RENDER_TICK');
console.log(JSON.stringify({status:'PASS',checks,pixelValidation:'STILL_REQUIRED_AFTER_READY',deadline:'OWNING_COLLECTOR_ORIGINAL_TWO_SECONDS'}));
