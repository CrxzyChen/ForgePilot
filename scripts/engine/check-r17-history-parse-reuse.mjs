import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {WorkspaceHistory} from '../../studio/workspace/history/index.ts';

const stage=process.argv[2];assert(['baseline','candidate'].includes(stage));
const contractPath='docs/testing/R17-HISTORY-PARSE-REUSE-v1.json',contract=JSON.parse(fs.readFileSync(contractPath,'utf8'));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
assert.equal(hash(contract.sourceBefore.path),contract.sourceBefore.sha256);
const out=fs.mkdtempSync(resolve('artifacts/engine-functional/r17-history-parse-reuse/'+stage+'-'));
const oraclePath=join(out,'original.mjs');
await build({stdin:{contents:fs.readFileSync(contract.sourceBefore.path,'utf8'),resolveDir:resolve('studio/workspace/history'),loader:'ts'},
 bundle:true,platform:'node',format:'esm',packages:'external',outfile:oraclePath,logLevel:'silent'});
const {WorkspaceHistory:Original}=await import(pathToFileURL(oraclePath).href);
const entry=(id,size=8)=>({id,label:id,createdAt:'2026-10-17T00:00:00Z',before:[{path:'scripts/value.txt',content:'a'.repeat(size)}],after:[{path:'scripts/value.txt',content:'b'.repeat(size)}]});
const state=()=>({schemaVersion:'1.0.0',cursor:2,entries:[entry('AAA'),entry('BBB')]});
const file=root=>join(root,'.aigame/local/workspace-history.json');
const put=(root,value)=>{fs.mkdirSync(dirname(file(root)),{recursive:true});fs.writeFileSync(file(root),typeof value==='string'?value:JSON.stringify(value));};
const cases=[];
function check(id,fn){try{fn();cases.push({id,status:'PASS'});}catch(e){cases.push({id,status:'FAIL',error:String(e.stack??e)});}}
function pair(name,fn,persistence='disk'){
 const roots=[join(out,name+'-oracle'),join(out,name+'-candidate')];for(const r of roots)put(r,state());
 const owners=[new Original(roots[0],persistence),new WorkspaceHistory(roots[1],persistence)];
 for(let i=0;i<2;i++)fn(owners[i],roots[i]);
 assert.deepEqual(owners[1].summary(),owners[0].summary());assert.deepEqual(owners[1].audit(),owners[0].audit());
 for(let i=0;i<owners[0].count;i++)assert.deepEqual(owners[1].entryAt(i),owners[0].entryAt(i));
}
check('same-size-same-mtime-external-edit',()=>pair('external',(h,r)=>{
 const before=fs.statSync(file(r));const text=fs.readFileSync(file(r),'utf8');put(r,text.replaceAll('AAA','ZZZ'));fs.utimesSync(file(r),before.atime,before.mtime);h.reload();assert.equal(h.entryAt(0).label,'ZZZ');
}));
check('deletion-and-recreation',()=>pair('deleted',(h,r)=>{fs.rmSync(file(r));h.reload();assert.equal(h.count,0);put(r,state());h.reload();assert.equal(h.count,2);}));
check('invalid-json-and-schema-reset',()=>pair('invalid',(h,r)=>{for(const value of ['{bad',{...state(),cursor:99}, {...state(),schemaVersion:'unknown'}]){put(r,value);h.reload();assert.equal(h.count,0);}put(r,state());h.reload();}));
check('entryAt-exposed-alias-does-not-survive-reload',()=>pair('entry',(h)=>{const e=h.entryAt(0);e.label='mutated';e.before[0].content='mutated';h.reload();assert.equal(h.entryAt(0).label,'AAA');}));
check('activeEntry-exposed-alias-does-not-survive-reload',()=>pair('active',(h)=>{h.activeEntry('AAA').label='mutated';h.reload();assert.equal(h.entryAt(0).label,'AAA');}));
check('append-input-alias-does-not-survive-reload',()=>pair('append',(h)=>{const e=entry('CCC');h.append(e);e.label='mutated';e.after[0].content='mutated';h.reload();assert.equal(h.entryAt(2).label,'CCC');}));
check('cursor-write-and-undo-branch-preserved',()=>pair('cursor',(h)=>{h.moveCursor(1);h.reload();h.append(entry('DDD'));h.reload();assert.equal(h.count,2);assert.equal(h.entryAt(1).id,'DDD');}));
check('failed-save-invalidates-in-memory-state',()=>pair('failed',(h,r)=>{
 const rename=fs.renameSync;fs.renameSync=(a,b)=>{if(b===file(r))throw Error('fixture rename failure');return rename(a,b);};syncBuiltinESMExports();
 try{assert.throws(()=>h.append(entry('CCC')),/fixture rename failure/);}finally{fs.renameSync=rename;syncBuiltinESMExports();}
 h.reload();assert.equal(h.count,2);
}));
check('memory-only-history-remains-memory-only',()=>pair('memory',(h,r)=>{assert.equal(h.count,0);h.append(entry('CCC'));put(r,'invalid');h.reload();assert.equal(h.count,1);},'memory'));
check('separate-owner-sees-new-durable-state',()=>pair('owners',(h,r)=>{const other=new Original(r);other.append(entry('CCC'));h.reload();assert.equal(h.count,3);}));
check('read-between-hash-and-parse-cannot-poison-identity',()=>pair('race',(h,r)=>{
 put(r,JSON.stringify(state()).replaceAll('AAA','ZZZ'));
 const read=fs.readFileSync;let once=false;
 fs.readFileSync=(p,...args)=>{if(p===file(r)&&!once){once=true;put(r,JSON.stringify(state()).replaceAll('AAA','YYY'));}return read(p,...args);};syncBuiltinESMExports();
 try{h.reload();}finally{fs.readFileSync=read;syncBuiltinESMExports();}
 assert.equal(h.audit().events[0].label,'YYY');put(r,JSON.stringify(state()).replaceAll('AAA','ZZZ'));h.reload();assert.equal(h.entryAt(0).label,'ZZZ');
}));
let work;
check('unchanged-reloads-avoid-full-string-and-parse',()=>{
 const root=join(out,'work');put(root,{schemaVersion:'1.0.0',cursor:32,entries:Array.from({length:32},(_,i)=>entry('work-'+i,65536))});
 const h=new WorkspaceHistory(root),path=file(root),bytes=fs.statSync(path).size;
 const native={read:fs.readFileSync,open:fs.openSync,close:fs.closeSync,readChunk:fs.readSync,parse:JSON.parse};
 let reads=0,parses=0,chunkBytes=0;const fds=new Set(),buffers=new Set();
 fs.readFileSync=(p,...args)=>{if(p===path)reads++;return native.read(p,...args);};
 fs.openSync=(p,...args)=>{const fd=native.open(p,...args);if(p===path)fds.add(fd);return fd;};
 fs.closeSync=(fd)=>{fds.delete(fd);return native.close(fd);};
 fs.readSync=(fd,buffer,...args)=>{const n=native.readChunk(fd,buffer,...args);if(fds.has(fd)){buffers.add(buffer);chunkBytes+=n;assert(buffer.byteLength<=65536);}return n;};
 JSON.parse=(value,...args)=>{if(typeof value==='string'&&value.includes('work-0'))parses++;return native.parse(value,...args);};syncBuiltinESMExports();
 try{for(let i=0;i<8;i++)h.reload();}finally{Object.assign(fs,{readFileSync:native.read,openSync:native.open,closeSync:native.close,readSync:native.readChunk});JSON.parse=native.parse;syncBuiltinESMExports();}
 work={reloads:8,fileBytes:bytes,fullStringReads:reads,parses,chunkBytes,ownedBuffers:buffers.size};
 assert.equal(reads,0);assert.equal(parses,0);assert.equal(chunkBytes,bytes*8);assert.equal(buffers.size,1);
});
const result={identity:contract.identity,stage,status:cases.every(c=>c.status==='PASS')?'PASS_WORK_AND_SEMANTICS':'FAIL',cases,work,
 hashes:Object.fromEntries([process.argv[1],contractPath,contract.sourceBefore.path,'studio/workspace/history/index.ts','studio/workspace/transactions/persistence.ts'].map(p=>[resolve(p),hash(p)])),qualification:'NOT_RUN',formalAdmission:false};
fs.writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({result:join(out,'result.json'),status:result.status,work,failed:cases.filter(c=>c.status==='FAIL').map(c=>c.id)}));
process.exitCode=result.status==='PASS_WORK_AND_SEMANTICS'?0:1;
