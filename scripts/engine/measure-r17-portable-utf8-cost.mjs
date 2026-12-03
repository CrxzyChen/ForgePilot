import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {cpus,platform,release} from 'node:os';
import {utf8ByteLength,decodeUtf8Fatal} from '../../studio/contracts/utf8.ts';

const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
const write=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n');
const stats=values=>{const a=values.toSorted((x,y)=>x-y);return{n:a.length,p50:a[Math.ceil(a.length*.5)-1],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)};};
if(process.argv[2]==='--actor'){
  const folder=resolve(process.argv[3]),repetition=Number(process.argv[4]),contract=JSON.parse(readFileSync(join(folder,'before.json'),'utf8'));
  for(const[path,digest]of Object.entries(contract.hashes))assert.equal(hash(path),digest);
  const unicode='界😀'.repeat(Math.floor(540672/7))+'a'.repeat(540672%7);
  const fixtures=[{id:'ascii-frame',text:' '.repeat(540672),decode:true},{id:'unicode-frame',text:unicode,decode:true},{id:'compact-json-limit',text:JSON.stringify({message:'a'.repeat(1048576-14)}),decode:false}];
  for(const f of fixtures){f.bytes=Buffer.from(f.text);assert.equal(f.bytes.length,f.decode?540672:1048576);f.sha256=createHash('sha256').update(f.bytes).digest('hex');}
  const decoder=new TextDecoder('utf-8',{fatal:true}),groups=[];
  const operations=fixtures.flatMap(f=>['portable-count','native-count',...(f.decode?['portable-decode','native-decode']:[])].map(method=>({f,method})));
  if(repetition===2)operations.reverse();
  for(const{f,method}of operations){
    const run=method==='portable-count'?()=>utf8ByteLength(f.text):method==='native-count'?()=>Buffer.byteLength(f.text):method==='portable-decode'?()=>decodeUtf8Fatal(f.bytes):()=>decoder.decode(f.bytes);
    const expected=method.endsWith('count')?f.bytes.length:f.text,samples=[];
    for(let index=0;index<108;index++){
      const startedMs=performance.now(),value=run(),endedMs=performance.now();assert.equal(value,expected);
      samples.push({index,phase:index<8?'warm':'measured',startedMs,endedMs,elapsedMs:endedMs-startedMs,result:typeof value==='string'?{kind:'string',codeUnits:value.length}:{kind:'number',value}});
    }
    groups.push({fixture:f.id,method,inputBytes:f.bytes.length,inputSha256:f.sha256,samples,summary:stats(samples.slice(8).map(s=>s.elapsedMs))});
  }
  write(join(folder,`actor-${repetition}.json`),{status:'PASS',repetition,pid:process.pid,node:process.versions,groups,qualification:'NOT_RUN'});
}else{
  const folder=mkdtempSync(resolve('artifacts/engine-functional/r17-contract-portability-repair/primitive-cost-'));
  const inputs=[process.argv[1],'studio/contracts/utf8.ts','docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',process.execPath];
  const hashes=Object.fromEntries(inputs.map(p=>[resolve(p),hash(p)]));
  const contract={identity:'r17-portable-utf8-primitive-cost/1',status:'FROZEN_BEFORE_ACTORS',hashes,actors:3,warmPerGroup:8,measuredPerGroup:100,hardware:{platform:platform(),release:release(),cpus:cpus().map(c=>c.model)},scope:'In-process primitive wall time on exact maximum wire frames and compact JSON byte limit; three fresh Node processes, second reverses group order. Native Buffer/TextDecoder are diagnostic oracles, not old full-service performance. String comparison is outside each timed call. No GUI/native-device actor overlaps. No memory, physical frame, transport, cross-process causal subtraction or full performance qualification. Earlier host/GUI reports remain bound to their pre-repair source, not automatically current.',formalAdmission:false,qualification:'NOT_RUN'};
  write(join(folder,'before.json'),contract);writeFileSync(join(folder,'actor-source.mjs'),readFileSync(process.argv[1]));writeFileSync(join(folder,'utf8-source.ts'),readFileSync('studio/contracts/utf8.ts'));
  const result={...contract,status:'RUNNING',actors:[]};write(join(folder,'result.json'),result);
  for(let repetition=1;repetition<=3;repetition++){
    const command=[process.argv[1],'--actor',folder,String(repetition)],run=spawnSync(process.execPath,command,{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:1024*1024});
    writeFileSync(join(folder,`actor-${repetition}.stdout.txt`),run.stdout??'');writeFileSync(join(folder,`actor-${repetition}.stderr.txt`),run.stderr??'');
    result.actors.push({command:[process.execPath,...command],exitCode:run.status,error:run.error?.message});write(join(folder,'result.json'),result);
    assert.equal(run.status,0,run.stderr);assert(!run.error);
  }
  for(const[p,h]of Object.entries(hashes))assert.equal(hash(p),h,p);
  result.status='COLLECTED_INDEPENDENT_REVIEW_REQUIRED';result.artifacts=Object.fromEntries([1,2,3].map(i=>{const p=join(folder,`actor-${i}.json`);return[p,hash(p)];}));write(join(folder,'result.json'),result);console.log(JSON.stringify({result:join(folder,'result.json'),status:result.status}));
}
