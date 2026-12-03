import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Attribution only. Reuse the exact isolated failing application and original
// fixture/probe assertions. A profiler run is never promoted to qualification.
const prior = resolve('artifacts/engine-functional/r16-ui2-workbench-runtime-boundary/run-TCOV7w');
const receiptPath='artifacts/engine-functional/R16/ui2-workbench-runtime-boundary-repetition-1/run-ej06bz/result.json';
const receipt=JSON.parse(readFileSync(receiptPath,'utf8'));
assert.equal(receipt.status,'FAIL');
const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
for(const [path, expected] of Object.entries(receipt.hashes)) assert.equal(hash(path),expected,path);
for(const [path, expected] of Object.entries(receipt.artifactHashes)) if(path.includes('dist\\electron')||path.includes('dist/electron'))assert.equal(hash(path),expected,path);
mkdirSync('artifacts/engine-product/N02',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-product/N02/host-delay-'));
let probe=readFileSync(prior+'/probe.mjs','utf8');
probe=probe.replace('const out='+JSON.stringify(prior),'const out='+JSON.stringify(out));
assert(probe.includes('const out='+JSON.stringify(out)));
const instrumentation=`
import fs from 'node:fs';import cp from 'node:child_process';import {syncBuiltinESMExports} from 'node:module';import {Session} from 'node:inspector';
const attribution=[],profile=new Session();profile.connect();
const post=(method,args={})=>new Promise((yes,no)=>profile.post(method,args,(error,result)=>error?no(error):yes(result)));
await post('Profiler.enable');await post('Profiler.start');
const origin=performance.now();let lastPulse=origin;const pulse=setInterval(()=>{const now=performance.now();if(now-lastPulse>25&&attribution.length<2000)attribution.push({op:'event-loop-gap',start:lastPulse-origin,ms:now-lastPulse});lastPulse=now},5);
for(const [owner,names] of [[fs,['readFileSync','readSync','openSync','realpathSync','statSync']],[cp,['spawn','spawnSync']]])for(const name of names){const original=owner[name];owner[name]=function(...args){const start=performance.now();try{return Reflect.apply(original,this,args)}finally{const ms=performance.now()-start;if(ms>2&&attribution.length<2000)attribution.push({op:name,start:start-origin,ms,path:typeof args[0]==='string'?args[0]:null,stack:new Error().stack})}}}syncBuiltinESMExports();
async function stopAttribution(){clearInterval(pulse);const result=await post('Profiler.stop');fs.writeFileSync(out+'/cpu-profile.json',JSON.stringify(result));fs.writeFileSync(out+'/host-delay.json',JSON.stringify({qualification:'NOT_RUN',attribution},null,2));profile.disconnect();}
`;
probe=probe.replace("process.env.AIGAME_STUDIO_ROOT=appRoot;",instrumentation+"\nprocess.env.AIGAME_STUDIO_ROOT=appRoot;");
probe=probe.replace('win?.destroy();app.exit(failure?1:0);','await stopAttribution();win?.destroy();app.exit(failure?1:0);');
writeFileSync(out+'/probe.mjs',probe);
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const child=spawn(createRequire(import.meta.url)('electron'),[out+'/probe.mjs'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let stdout='',stderr='';child.stdout.on('data',v=>stdout=(stdout+v).slice(-200000));child.stderr.on('data',v=>stderr=(stderr+v).slice(-200000));
const timer=setTimeout(()=>child.kill(),600000);
const exit=await new Promise<number|null>((yes,no)=>{child.once('close',yes);child.once('error',no)}).finally(()=>clearTimeout(timer));
writeFileSync(out+'/process.json',JSON.stringify({exit,stdout,stderr,qualification:'NOT_RUN',prior,receiptPath},null,2));
console.log(out);if(exit!==0)process.exitCode=1;
