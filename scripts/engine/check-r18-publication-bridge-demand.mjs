import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runEngineGate} from './evidence.ts';
import {RuntimePublicationBridgeDemand} from '../../studio/electron/runtime-publication-bridge-demand.ts';

const baseline=process.argv.includes('--baseline');
const main=readFileSync('studio/electron/main.ts','utf8');
const start=main.indexOf('  workspace.onRuntimePublication((runtime) => {');
const end=main.indexOf("  }, 'immutable-transport');",start);
assert(start>0&&end>start);
const body=main.slice(start+'  workspace.onRuntimePublication((runtime) => {'.length,end);
const cases=[{id:'ordinary-port-only-publication-does-not-also-send-unused-bridge-ipc',run(){
 let bridge=0,port=0;const deliveries=[];
 // Execute the actual local callback, including the frozen pre-edit baseline.
 // eslint-disable-next-line typescript/no-implied-eval
 const publish=new Function('mainWindow','packRuntimeControllerPublication','IPC_CHANNELS','runtimePublicationPorts','runtime',body);
 const window={isDestroyed:()=>false,webContents:{send:(_channel,v)=>{bridge++;deliveries.push(v);}}};
 const ports={publish:()=>port++,publishBridge:()=>{}};
 for(let tick=1;tick<=120;tick++)publish(window,v=>v,{workspaceRuntimeState:'state'},ports,{tick});
 assert.equal(port,120);assert.equal(bridge,0,'UNSUBSCRIBED_BRIDGE_MUST_NOT_SEND');
 return{publications:120,portDeliveries:port,unsubscribedBridgeDeliveries:bridge};
}}, {id:'preload-demand-shares-registration-and-last-dispose-retires-once',async run(){
 const rows=[];const d=new RuntimePublicationBridgeDemand(async active=>{rows.push(active);});
 const a=d.acquire(),b=d.acquire();await d.ready();assert.deepEqual(rows,[true]);
 a();a();await d.ready();assert.deepEqual(rows,[true]);b();await d.ready();assert.deepEqual(rows,[true,false]);
 const c=d.acquire();await d.ready();c();await d.ready();assert.deepEqual(rows,[true,false,true,false]);
 return{listeners:3,registrationTransitions:rows};
}}, {id:'pending-registration-coalesces-cancellation-and-reactivation-without-message-queue',async run(){
 const rows=[];let unblock;const d=new RuntimePublicationBridgeDemand(active=>{rows.push(active);return new Promise(resolve=>{unblock=resolve;});});
 const a=d.acquire();a();const b=d.acquire();assert.deepEqual(rows,[true]);unblock();await d.ready();
 b();assert.deepEqual(rows,[true,false]);const c=d.acquire();unblock();
 for(let i=0;i<8&&rows.length<3;i++)await Promise.resolve();assert.deepEqual(rows,[true,false,true]);
 unblock();await d.ready();c();unblock();await d.ready();assert.deepEqual(rows,[true,false,true,false]);
 return{maximumConcurrentRegistrations:1,publicationQueue:0,transitions:rows};
}}, {id:'registration-failure-is-observable-and-does-not-assert-active-or-loop-retry',async run(){
 const rows=[];let failed=true;const d=new RuntimePublicationBridgeDemand(async active=>{rows.push(active);if(failed)throw Error('rejected');});
 const a=d.acquire();await assert.rejects(d.ready(),/rejected/);assert.deepEqual(rows,[true]);
 failed=false;await d.ready();assert.deepEqual(rows,[true,true]);a();await d.ready();assert.deepEqual(rows,[true,true,false]);
 return{failureObserved:true,retryOnlyOnRequest:true};
}}, {id:'last-microtask-demand-change-is-included-in-ready-barrier',async run(){
 const rows=[];const d=new RuntimePublicationBridgeDemand(async active=>{rows.push(active);if(active)queueMicrotask(()=>queueMicrotask(()=>release()));});
 const release=d.acquire();await d.ready();assert.deepEqual(rows,[true,false]);return{transitions:rows};
}}];
await runEngineGate('R18','r18-engine-qualification/1',baseline?'publication-bridge-demand-baseline':'publication-bridge-demand',
 baseline?'BASELINE':'DEMAND_OWNERSHIP_NOT_QUALIFICATION',cases,[process.argv[1],'studio/electron/main.ts','studio/electron/preload.ts',
 'studio/electron/contracts.ts','studio/electron/runtime-publication-port.ts','studio/electron/runtime-publication-bridge-demand.ts','docs/testing/R18-PUBLICATION-BRIDGE-DEMAND-v1.json']);
