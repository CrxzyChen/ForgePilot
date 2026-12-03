import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {boundLifecycleObserver} from './bounded-lifecycle-observer.ts';
import {reconstructLifecycleRecords} from './lifecycle-record-writes.ts';
import {runEngineGate} from './evidence.ts';
const sourcePath='artifacts/engine-functional/r16-memory-plateau-workbench/run-mAcJd9/probe.mjs',source=readFileSync(sourcePath,'utf8');
const base=resolve('artifacts/engine-functional/r16-bounded-observer-retention');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'controls-'));
const dir=()=>mkdtempSync(join(out,'records-'));
const write=(root,name,value)=>writeFileSync(join(root,name+'.json'),JSON.stringify(value));
await runEngineGate('R16','r16-bounded-observer-retention/1','bounded-observer-controls','BASELINE',[
 {id:'missing-and-ambiguous-source-anchors-rejected',run(){assert.throws(()=>boundLifecycleObserver(source.replace('cycles=[];','cycles = [];')));assert.throws(()=>boundLifecycleObserver(source+'\ncycles.push(sample);'));assert.throws(()=>boundLifecycleObserver(source.replace("write('cycle-'+cycle,sample)","write('cycles',cycles)")));}},
 {id:'unconverted-history-consumer-rejected',run(){assert.throws(()=>boundLifecycleObserver(source+'\nvoid processObservations.length;'));assert.throws(()=>boundLifecycleObserver(source+'\ncycles.push(other);'));}},
 {id:'missing-cycle-and-noncanonical-identity-rejected',run(){const a=dir();write(a,'cycle-0',{cycle:0});write(a,'cycle-2',{cycle:2});assert.throws(()=>reconstructLifecycleRecords(a));const b=dir();write(b,'cycle-00',{cycle:0});assert.throws(()=>reconstructLifecycleRecords(b));}},
 {id:'retry-label-and-attempt-gaps-rejected',run(){const a=dir();write(a,'process-observation-0-0',{observation:0,label:'before',sample:{attempt:0}});write(a,'process-observation-0-1',{observation:0,label:'after',sample:{attempt:1}});assert.throws(()=>reconstructLifecycleRecords(a));const b=dir();write(b,'process-observation-0-1',{observation:0,label:'before',sample:{attempt:1}});assert.throws(()=>reconstructLifecycleRecords(b));}},
], [process.argv[1],sourcePath,'scripts/engine/bounded-lifecycle-observer.ts','scripts/engine/lifecycle-record-writes.ts','scripts/engine/evidence.ts','docs/testing/R16-BOUNDED-OBSERVER-RETENTION-v1.json']);
