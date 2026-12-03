import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {hashFile,readJson} from './evidence.ts';
assert(process.versions.electron,'Use the actual Electron Node runtime.');
const mode=process.argv[2];assert(['baseline','implemented'].includes(mode));
const contract='docs/design/R17-CHANGESET-LIST-OWNERSHIP-v1.json',replay='docs/testing/R17-WORKBENCH-LOCK-FAILURE-REPLAY-v1.json';
const sourceRoot=readJson(replay).sourceRoot,retainedPath='artifacts/engine-functional/r17-workbench-lock-failure-replay/diagnostic-v71VlL/result.json',retained=readJson(retainedPath).retainedProject;
const walk=root=>fs.readdirSync(root,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(join(root,d.name)):[join(root,d.name)]);
const inventory=root=>Object.fromEntries(walk(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]).sort(([a],[b])=>a.localeCompare(b)));
assert.deepEqual(inventory(sourceRoot),retained);assert.equal(Object.keys(retained).length,1619);
const base=resolve('artifacts/engine-functional/r17-changeset-list-ownership');fs.mkdirSync(base,{recursive:true});const out=fs.mkdtempSync(join(base,mode+'-')),root=join(out,'project');fs.cpSync(sourceRoot,root,{recursive:true});assert.deepEqual(inventory(root),retained);
const deps=await build({entryPoints:[process.argv[1]],platform:'node',format:'esm',bundle:true,packages:'external',write:false,metafile:true,logLevel:'silent'});
const paths=[process.argv[1],process.execPath,contract,replay,retainedPath,...Object.keys(deps.metafile.inputs),...walk(sourceRoot)];
const bindings=Object.fromEntries([...new Set(paths)].map(p=>[p,hashFile(p)]));
for(const p of Object.keys(deps.metafile.inputs)){const target=join(out,'sources',p);fs.mkdirSync(dirname(target),{recursive:true});fs.copyFileSync(p,target);}
const report={identity:'r17-changeset-list-ownership-evidence/1',mode,status:'RUNNING',versions:process.versions,bindings,root,originalFiles:1619,rows:[],qualification:'NOT_RUN',formalAdmission:false};
const save=()=>fs.writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');save();
const options={projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')};let registry;
try{
 registry=new StudioCommandRegistry(options);const changes=new StudioChangeSetService({...options,registry});
 const changesRoot=join(root,'.aigame/local/changes'),stored=fs.readdirSync(changesRoot).filter(n=>n.endsWith('.json')).map(n=>({path:join(changesRoot,n),raw:fs.readFileSync(join(changesRoot,n),'utf8')}));assert.equal(stored.length,775);
 const expected=()=>stored.map(({path})=>{const{approvedFiles:_a,originalFiles:_o,...publicValue}=JSON.parse(fs.readFileSync(path,'utf8'));return publicValue;}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 const originalRead=fs.readFileSync,originalFrom=Buffer.from,originalClone=globalThis.structuredClone;
 function measure(kind){
  const work={storedReads:0,base64Decodes:0,additionalClones:0,cloneWallMs:0};
  fs.readFileSync=function(path,...args){if(typeof path==='string'&&dirname(path)===changesRoot)work.storedReads++;return Reflect.apply(originalRead,fs,[path,...args]);};
  Buffer.from=function(...args){if(args[1]==='base64')work.base64Decodes++;return Reflect.apply(originalFrom,Buffer,args);};
  globalThis.structuredClone=function(...args){work.additionalClones++;const t=performance.now();try{return Reflect.apply(originalClone,globalThis,args);}finally{work.cloneWallMs+=performance.now()-t;}};
  syncBuiltinESMExports();let value,wallMs;try{const start=performance.now();value=changes.list();wallMs=performance.now()-start;}finally{fs.readFileSync=originalRead;Buffer.from=originalFrom;globalThis.structuredClone=originalClone;syncBuiltinESMExports();}
  assert.deepEqual(value,expected());assert.equal(work.storedReads,775);assert.equal(work.base64Decodes,0);
  const text=JSON.stringify(value),path=join(out,kind+'.json.gz');fs.writeFileSync(path,gzipSync(text));
  const row={kind,records:value.length,work,wallMs,completePublicBytes:Buffer.byteLength(text),publicSha256:createHash('sha256').update(text).digest('hex'),artifact:{path,sha256:hashFile(path)},zeroAdditionalCopies:work.additionalClones===0?'PASS':'FAIL'};report.rows.push(row);save();return value;
 }
 const first=measure('first');first[0].summary='caller edit';first[0].files[0].path='caller/nested';first[0].operations[0].command='caller.command';if(first[0].approval)first[0].approval.contentHash='caller hash';const second=measure('repeated');assert.notEqual(first[0].summary,second[0].summary);
 const edited=stored[0],v=JSON.parse(edited.raw),summary=(v.summary[0]==='N'?'n':'N')+v.summary.slice(1),changed=edited.raw.replace(JSON.stringify(v.summary),JSON.stringify(summary));assert.notEqual(changed,edited.raw);assert.equal(Buffer.byteLength(changed),Buffer.byteLength(edited.raw));assert.deepEqual(JSON.parse(changed),{...v,summary});
 fs.utimesSync(edited.path,1700000000,1700000000);const before=fs.statSync(edited.path);fs.writeFileSync(edited.path,changed);fs.utimesSync(edited.path,1700000000,1700000000);const after=fs.statSync(edited.path);assert.equal(before.size,after.size);assert.equal(before.mtimeMs,after.mtimeMs);measure('same-length-same-mtime-edit');fs.writeFileSync(edited.path,edited.raw);
 registry.dispose();registry=undefined;assert.deepEqual(inventory(root),retained);assert.deepEqual(inventory(sourceRoot),retained);
 for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
 report.zeroAdditionalCopies=report.rows.every(r=>r.zeroAdditionalCopies==='PASS')?'PASS':'FAIL';
 if(mode==='implemented')assert.equal(report.zeroAdditionalCopies,'PASS');else assert.equal(report.zeroAdditionalCopies,'FAIL');
 report.status='SCOPED_OWNERSHIP_AND_WORK_VERIFIED';report.sourceAndHistoryUnchanged=true;report.semanticCalls=3;
}catch(e){report.status='FAIL';report.error=String(e.stack??e);process.exitCode=1;}finally{registry?.dispose();save();}
console.log(JSON.stringify({result:join(out,'result.json'),status:report.status,target:report.zeroAdditionalCopies,rows:report.rows.map(({kind,work,wallMs})=>({kind,work,wallMs}))}));
