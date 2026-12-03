import assert from 'node:assert/strict';
import {constants} from 'node:buffer';
import {createHash} from 'node:crypto';
import {createReadStream,mkdirSync,mkdtempSync,readFileSync,existsSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {drainCdpTrace} from './r16-cdp-trace-stream.mjs';

const requestPath=resolve(process.argv[2]),request=JSON.parse(readFileSync(requestPath,'utf8'));
const base=resolve('artifacts/engine-functional/r16-wpr-export-recovery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),cases=[];
const sha=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
async function fileHash(path){const digest=createHash('sha256');for await(const chunk of createReadStream(path))digest.update(chunk);return digest.digest('hex');}
async function check(id,action){try{cases.push({id,status:'PASS',detail:await action()});}catch(error){cases.push({id,status:'FAIL',error:String(error.stack??error)});}}
const old=resolve('artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4');
await check('original-string-limit-failure-and-real-export-baseline',()=>{
 const host=JSON.parse(readFileSync(join(old,'result.json'),'utf8')),recorder=JSON.parse(readFileSync(join(old,'wpr-control/result.json'),'utf8'));
 assert.equal(host.status,'FAIL');assert(host.errors[0].includes('WPR_STATE_TIMEOUT:STOPPED'));assert.equal(host.errors[1],'RangeError: Invalid string length');
 assert.equal(recorder.status,'RECORDED_NOT_QUALIFIED');assert.equal(recorder.failure,null);assert.equal(recorder.finalStateVerified,true);
 const stop=recorder.commands[2],seconds=(BigInt(stop.endedUnixNs)-BigInt(stop.startedUnixNs))/1000000000n;
 assert(seconds>=44n);assert.throws(()=>'x'.repeat(constants.MAX_STRING_LENGTH+1),RangeError);
 return {stopSeconds:Number(stop.endedUnixNs)/1e9-Number(stop.startedUnixNs)/1e9,legacyStringLimit:constants.MAX_STRING_LENGTH,hostStatus:'FAIL'};
});
await check('streamed-plain-and-base64-byte-preservation',async()=>{
 const chunks=[{data:'{"traceEvents":[{"name":"中文🙂"}],"value":"'},
  {data:Buffer.from([0xe4,0xb8]).toString('base64'),base64Encoded:true},
  {data:Buffer.from([0xad]).toString('base64'),base64Encoded:true},
  {data:'"}',eof:true}];
 let index=0,closed=0;
 const command=async(name,args)=>{assert.equal(args.handle,'modeled-small');if(name==='IO.close'){closed++;return{};}assert.equal(name,'IO.read');assert.equal(args.size,1024*1024);return chunks[index++];};
 const path=join(out,'small-trace.json'),result=await drainCdpTrace(command,'modeled-small',path);
 assert.equal(result.status,'PASS');assert.equal(closed,1);assert.equal(index,chunks.length);
 assert.equal(readFileSync(path,'utf8'),'{"traceEvents":[{"name":"中文🙂"}],"value":"中"}');
 assert.equal(JSON.parse(readFileSync(path,'utf8')).value,'中');assert.equal(result.sha256,sha(path));
 return {bytes:result.bytes,chunks:result.chunks,transport:'MODELED_CDP_IO_ACTUAL_FILESYSTEM'};
});
await check('above-v8-string-limit-stream-with-bounded-chunks',async()=>{
 const paddingBytes=constants.MAX_STRING_LENGTH+16384,chunk='x'.repeat(1024*1024);
 const prefix='{"traceEvents":[],"padding":"',suffix='"}';let remaining=paddingBytes,phase=0,closed=0;
 const expected=createHash('sha256');expected.update(prefix);for(let left=paddingBytes;left>0;left-=chunk.length)expected.update(chunk.slice(0,Math.min(left,chunk.length)));expected.update(suffix);
 const command=async(name,args)=>{if(name==='IO.close'){closed++;return{};}assert.equal(args.size,1024*1024);if(phase++===0)return{data:prefix};if(remaining){const n=Math.min(remaining,chunk.length);remaining-=n;return{data:chunk.slice(0,n)};}return{data:suffix,eof:true};};
 const path=join(out,'large-trace.json'),result=await drainCdpTrace(command,'modeled-large',path);
 assert.equal(result.bytes,Buffer.byteLength(prefix)+paddingBytes+Buffer.byteLength(suffix));assert(result.bytes>constants.MAX_STRING_LENGTH);
 assert.equal(statSync(path).size,result.bytes);assert.equal(result.maxChunkBytes,1024*1024);assert.equal(closed,1);
 assert.equal(result.sha256,expected.digest('hex'));assert.equal(await fileHash(path),result.sha256);
 return {bytes:result.bytes,chunks:result.chunks,maxChunkBytes:result.maxChunkBytes,legacyLimit:constants.MAX_STRING_LENGTH,transport:'MODELED_CDP_IO_ACTUAL_FILESYSTEM'};
});
await check('stream-failure-keeps-partial-and-rejects-success',async()=>{
 let index=0,closed=0;const path=join(out,'failed-trace.json');
 const command=async(name)=>{if(name==='IO.close'){closed++;throw Error('MODELED_CLOSE_FAILURE');}if(index++===0)return{data:'{"traceEvents":['};throw Error('MODELED_READ_FAILURE');};
 await assert.rejects(drainCdpTrace(command,'modeled-failure',path),/TRACE_STREAM_FAILED/);
 assert(!existsSync(path));assert.equal(readFileSync(path+'.partial','utf8'),'{"traceEvents":[');
 const result=JSON.parse(readFileSync(path+'.stream-result.json','utf8'));assert.equal(result.status,'FAIL');assert.equal(result.eof,false);assert.equal(closed,1);
 assert(result.errors[0].includes('MODELED_READ_FAILURE'));assert(result.errors[1].includes('MODELED_CLOSE_FAILURE'));assert.equal(result.sha256,sha(path+'.partial'));
 return {partialBytes:result.bytes,errors:result.errors,transport:'MODELED_CDP_IO_ACTUAL_FILESYSTEM'};
});
await check('exact-probe-derivative-and-bounded-finalization',()=>{
 const prepared=dirname(requestPath),preparation=JSON.parse(readFileSync(join(prepared,'preparation.json'),'utf8'));
 const previous=JSON.parse(readFileSync(preparation.previousRequest,'utf8'));
 const delta=JSON.parse(readFileSync(join(prepared,'exact-probe-delta.json'),'utf8'));assert.equal(delta.length,5);
 let text=readFileSync(previous.entry,'utf8');for(const row of delta){assert.equal(text.split(row.before).length,2);text=text.replace(row.before,row.after);}
 assert.equal(readFileSync(request.entry,'utf8'),text);
 assert(text.includes('const exportDeadline=performance.now()+90000;wprCue(\'stop\');await stopTrace();'));
 assert(text.includes('deadline=performance.now()+45000'));assert(!text.includes("let text='';for(;;)"));
 const original=readFileSync(resolve('scripts/engine/r16-studio-steady-trace-probe.mjs'),'utf8');
 const assertions=original.split('\n').filter(line=>line.includes('assert')&&!line.startsWith('import')&&!line.includes('assert(complete.stream)'));
 for(const line of assertions)assert(text.includes(line),line);
 for(const [path,hash]of Object.entries(preparation.hashes))assert.equal(sha(path),hash,path);
 assert(!existsSync(join(request.control,'state.json')));assert.notEqual(request.nonce,previous.nonce);
 return {exactChanges:5,preservedAssertionLines:assertions.length,postMeasureAckSeconds:90,capturingAckSeconds:45,actualRecording:'NOT_RUN'};
});
const hashes=Object.fromEntries([resolve(process.argv[1]),resolve('scripts/engine/r16-cdp-trace-stream.mjs'),resolve('docs/testing/R16-WPR-EXPORT-RECOVERY.json'),requestPath,join(old,'result.json'),join(old,'wpr-control/result.json')].map(path=>[path,sha(path)]));
const result={identity:'r16-wpr-export-recovery/1',status:cases.every(row=>row.status==='PASS')?'PASS':'FAIL',cases,passed:cases.filter(row=>row.status==='PASS').length,failed:cases.filter(row=>row.status==='FAIL').length,qualification:'NOT_RUN',hashes,scope:'Modeled CDP IO with actual small/large/partial filesystem bytes and exact derivative checks. No real Chromium/WPR/GPU qualification.'};
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({status:result.status,passed:result.passed,failed:result.failed,result:join(out,'result.json')}));
process.exitCode=result.status==='PASS'?0:1;
