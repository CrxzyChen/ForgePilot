import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';
import {runEngineGate} from './evidence.ts';

const executable=resolve('target/debug/studio-host-clock.exe');
const version='native-host-clock/1';
function open(args:string[]=[]){
  const child=spawn(executable,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});
  const rows:unknown[]=[],waiters:{resolve:(v:unknown)=>void,reject:(e:Error)=>void}[]=[];
  let stderr='',ended=false;
  child.stderr.on('data',b=>{stderr+=b;});
  const lines=createInterface({input:child.stdout});
  lines.on('line',line=>{const value=JSON.parse(line);rows.push(value);waiters.shift()?.resolve(value);});
  const close=new Promise<number|null>((yes,no)=>{child.once('error',no);child.once('close',code=>{ended=true;for(const w of waiters.splice(0))w.reject(Error('CLOSED_BEFORE_REPLY'));yes(code);});});
  // Always await/observe process retirement, including failed admission.
  close.catch(()=>{});
  let cursor=0;
  const next=async()=>{if(cursor<rows.length)return rows[cursor++];assert(!ended);const value=await new Promise((resolve:(v:unknown)=>void,reject)=>waiters.push({resolve,reject}));cursor++;return value;};
  const timeout=setTimeout(()=>child.kill(),5000);
  close.finally(()=>{clearTimeout(timeout);lines.close();}).catch(()=>{});
  return{child,rows,next,close,get stderr(){return stderr;},send(value:unknown){child.stdin.write(JSON.stringify(value)+'\n');}};
}
const request=(id:number,waitMicros=17000)=>({version,id,waitMicros});
async function rejection(text:string,code:string){
  const h=open();assert.deepEqual(await h.next(),{version,status:'ready'});h.child.stdin.end(text);
  assert.deepEqual(await h.next(),{version,status:'failed',code});assert.notEqual(await h.close,0);assert.equal(h.rows.length,2);
  return{code,exitObserved:true,pid:h.child.pid};
}
await runEngineGate('R16','r16-game-ui-audio/1','host-clock-native','CONSTRUCTION_NOT_STUDIO_INTEGRATION',[
 {id:'one-hundred-ordered-native-waits-and-EOF-retirement',async run(){
  const h=open();assert.deepEqual(await h.next(),{version,status:'ready'});const waits:number[]=[];
  for(let id=1;id<=100;id++){const begin=performance.now();h.send(request(id));assert.deepEqual(await h.next(),{version,status:'fired',id});waits.push(performance.now()-begin);}
  h.child.stdin.end();assert.equal(await h.close,0);assert(waits.every(ms=>ms>=17));const sorted=[...waits].sort((a,b)=>a-b);
  return{pid:h.child.pid,waits,meanMs:waits.reduce((a,b)=>a+b,0)/100,p95Ms:sorted[94],allMinimumWaitsRespected:true,qualification:'NOT_RUN'};
 }},
 {id:'malformed-and-partial-frames-fail-before-dispatch',async run(){return await Promise.all([rejection('not-json\n','INVALID_JSON'),rejection(JSON.stringify(request(1)),'PARTIAL_FRAME')]);}},
 {id:'oversized-frame-rejects-valid-suffix',async run(){return await rejection(' '.repeat(1025)+'\n'+JSON.stringify(request(1))+'\n','FRAME_LIMIT');}},
 {id:'strict-fields-bounds-and-consecutive-request-identities',async run(){
  const bad=[];for(const value of [{...request(1),extra:1},request(0),request(1,0),request(1,100001)]){
   bad.push(await rejection(JSON.stringify(value)+'\n','extra'in value?'INVALID_REQUEST':value.id===0?'INVALID_ID':'INVALID_WAIT'));
  }
  const h=open();await h.next();h.send(request(1,1));assert.deepEqual(await h.next(),{version,status:'fired',id:1});h.send(request(1,1));
  assert.deepEqual(await h.next(),{version,status:'failed',code:'INVALID_ID'});assert.notEqual(await h.close,0);return{bad,duplicateIdRejected:true};
 }},
 {id:'closed-reader-and-unexpected-arguments-retire',async run(){
  const h=open();await h.next();h.send(request(1,100000));h.child.stdout.destroy();h.child.stdin.end();assert.notEqual(await h.close,0);
  const args=open(['--project','ignored']);assert.notEqual(await args.close,0);assert.equal(args.rows.length,0);return{brokenPipeExit:true,unexpectedArgumentsRejected:true};
 }},
],['scripts/engine/check-r16-host-clock-native.ts','studio/runtime-host/native-clock/Cargo.toml','studio/runtime-host/native-clock/src/main.rs','Cargo.toml','Cargo.lock','docs/design/R16-HOST-CLOCK-CONTRACT.json',executable]);
