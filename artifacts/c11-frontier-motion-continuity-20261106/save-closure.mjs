// Evidence-side copy only. Native storage admission still owns schema/solver validation.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {basename,dirname,join} from 'node:path';
const limit=4*1024*1024;
const hash=b=>createHash('sha256').update(b).digest('hex');
const write=(p,b)=>writeFileSync(p,b,{flag:'wx'});
export function readClosure(rootPath,parts){
 const st=lstatSync(rootPath);assert(st.isFile()&&!st.isSymbolicLink()&&st.size<=limit);
 const bytes=readFileSync(rootPath),envelope=JSON.parse(bytes.toString('utf8'));
 assert.deepEqual(Object.keys(envelope).sort(),['dataVersion','formatVersion','gameId','payload','sha256']);
 assert.equal(envelope.gameId,'local:game-7f6be94fca');assert.equal(envelope.formatVersion,3);assert([5,6].includes(envelope.dataVersion));
 assert.equal(hash(Buffer.from(JSON.stringify([envelope.formatVersion,envelope.gameId,envelope.dataVersion,envelope.payload]))),envelope.sha256);
 const value=JSON.parse(envelope.payload);let runtime=value;
 if(envelope.dataVersion===6){assert.deepEqual(Object.keys(value).sort(),['runtimeSave','version','visualEffects']);assert.equal(value.version,'native-player-save/6');runtime=value.runtimeSave;}
 assert.equal(runtime.version,'native-player-save/5');assert.equal(runtime.physicsCheckpoint.version,'native-physics-transfer/2');
 const refs=runtime.physicsCheckpoint.regions;assert(Array.isArray(refs)&&refs.length>0&&refs.length<=256);assert.equal(new Set(refs.map(r=>r.id)).size,refs.length);
 const packs=new Map();
 for(const row of refs){
  assert.deepEqual(Object.keys(row).sort(),['bytes','id','offset','pack','packBytes','sha256']);
  assert(typeof row.id==='string'&&/^[A-Za-z0-9:_./-]{1,256}$/u.test(row.id));
  assert(/^[a-f0-9]{64}$/u.test(row.pack)&&/^[a-f0-9]{64}$/u.test(row.sha256));
  assert(Number.isSafeInteger(row.bytes)&&row.bytes>0&&Number.isSafeInteger(row.offset)&&row.offset>=8&&Number.isSafeInteger(row.packBytes)&&row.packBytes>8&&row.packBytes<=limit&&row.offset+row.bytes<=row.packBytes);
  if(!packs.has(row.pack)){
   const p=join(parts,row.pack+'.pack'),s=lstatSync(p);assert(s.isFile()&&!s.isSymbolicLink()&&s.size===row.packBytes);
   const data=readFileSync(p);assert.equal(data.subarray(0,8).toString(),'AIGPART1');assert.equal(hash(data),row.pack);packs.set(row.pack,data);
  }
  const data=packs.get(row.pack);assert.equal(data.length,row.packBytes);assert.equal(hash(data.subarray(row.offset,row.offset+row.bytes)),row.sha256);
 }
 assert(packs.size<=8&&bytes.length+[...packs.values()].reduce((n,b)=>n+b.length,0)<=limit);
 return {bytes,packs,sourceRevision:runtime.sourceRevision,dataVersion:envelope.dataVersion,rootSha256:hash(bytes),
  inventory:[...packs].map(([h,b])=>({name:h+'.pack',bytes:b.length,sha256:h})).sort((a,b)=>a.name.localeCompare(b.name))};
}
export function captureClosure(rootPath,nativeParts,destination){
 const c=readClosure(rootPath,nativeParts),folder=destination+'.parts';assert(!existsSync(destination)&&!existsSync(folder));mkdirSync(folder);
 for(const[h,bytes]of c.packs)write(join(folder,h+'.pack'),bytes);
 write(destination,c.bytes);write(destination+'.capture.json',JSON.stringify({rootSha256:c.rootSha256,packDirectory:basename(folder),packs:c.inventory,scope:'Actual root plus every referenced immutable pack copied together; whole-pack and slice hashes checked. Native load remains authoritative.'},null,2)+'\n');
 return c;
}
export function seedClosure(capturedRoot,saveRoot,slot){
 const metadata=JSON.parse(readFileSync(capturedRoot+'.capture.json','utf8'));
 assert.equal(metadata.packDirectory,basename(capturedRoot)+'.parts');
 const c=readClosure(capturedRoot,join(dirname(capturedRoot),metadata.packDirectory));
 assert.equal(c.rootSha256,metadata.rootSha256);assert.deepEqual(c.inventory,metadata.packs);
 const destination=join(saveRoot,slot+'.json'),parts=join(saveRoot,'.'+slot+'.parts');assert(!existsSync(destination)&&!existsSync(parts));mkdirSync(parts,{recursive:true});
 for(const[h,bytes]of c.packs)write(join(parts,h+'.pack'),bytes);
 write(destination,c.bytes);const confirmed=readClosure(destination,parts);assert.equal(confirmed.rootSha256,c.rootSha256);assert.deepEqual(confirmed.inventory,c.inventory);
 return {sourcePath:capturedRoot,destination,sha256:c.rootSha256,dataVersion:c.dataVersion,sourceRevision:c.sourceRevision,packs:c.inventory};
}
