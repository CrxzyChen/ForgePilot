import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {resolve} from 'node:path';
import {captureControllerNumberWire} from '../fixtures/controller-number-wire-capture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-controller-number-wire-before/run-Wr43Yi/result.json';
const baseline=JSON.parse(readFileSync(baselinePath,'utf8')),frame=baseline.cases[0].details.frames[0];assert.equal(hashFile(frame),baseline.hashes[frame]);
const files:string[]=[];mkdirSync('artifacts/engine-functional/r15-controller-number-wire-electron',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-number-wire-electron/run-'));
const summarize=(numbers:number[])=>{const sorted=[...numbers].sort((a,b)=>a-b);return{mean:numbers.reduce((a,b)=>a+b,0)/numbers.length,p95:sorted[Math.ceil(sorted.length*.95)-1]};};
await runEngineGate('R15','r15-render-animation/1','studio-controller-number-wire-electron','DIAGNOSTIC',[
 {id:'real-isolated-electron-contextBridge-complete32actor-transport-and-full-admission',async run(){
  const path=await captureControllerNumberWire(output,frame,files),result=JSON.parse(readFileSync(path,'utf8'));assert.equal(result.status,'PASS');assert.equal(result.rows.length,4320);
  const reports=[];for(let run=0;run<3;run++)for(const route of ['object','packed']){const rows=result.rows.filter((r:any)=>r.run===run&&r.route===route&&!r.warm);assert.equal(rows.length,600);
   assert(rows.every((r:any)=>r.actors===32&&r.numericFields===result.rows[0].numericFields&&(route!=='packed'||r.isArrayBuffer===true)));
   reports.push({run,route,samples:rows.length,encodeMs:summarize(rows.map((r:any)=>r.encodeMs)),sendMs:summarize(rows.map((r:any)=>r.sendMs)),fullDecodeMs:summarize(rows.map((r:any)=>r.decodeMs)),encodeIpcBridgeDecodeVerifyAckMs:summarize(rows.map((r:any)=>r.totalMs))});
  }return{path,reports,versions:result.versions,scope:'Prototype isolated full-packet transport only; includes conservative observer/ack cost. Not ordinary viewport/performance acceptance or default SDK support.'};
 }}
],['scripts/engine/check-r15-studio-controller-number-wire-electron.ts','scripts/fixtures/controller-number-wire-capture.ts','studio/contracts/native-controller-wire.ts','studio/presentation/native-controller-wire.ts','studio/resource-validation/native-controller-render.ts','studio/resource-validation/native-animation-pose.ts','docs/design/R15-STUDIO-CONTROLLER-NUMBER-WIRE-CONTRACT.json',baselinePath,frame,'node_modules/electron/package.json'],()=>files);
