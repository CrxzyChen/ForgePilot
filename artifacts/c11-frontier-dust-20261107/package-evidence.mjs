// Cold evidence capture; does not modify the ordinary package or service.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {copyFileSync,lstatSync,readFileSync} from 'node:fs';
import {basename,dirname,join,relative,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {validatePackage as matrixPackageContract} from './package-contract.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
function read(path,max){const s=lstatSync(path);assert(s.isFile()&&!s.isSymbolicLink()&&s.size<=max);return readFileSync(path);}
export function capturePrepared({out,packagePath,contract,write,receipt=null,beforePath=null}){
 const bytes=read(packagePath,64*1024*1024),payload=JSON.parse(bytes.toString('utf8'));
 const selection=payload.texturePreparation;assert.deepEqual(Object.keys(selection).sort(),['indexSha256','version']);assert.equal(selection.version,'native-texture-delivery/2');
 const indexPath=join(dirname(packagePath),'.aigame-textures/index.json'),indexBytes=read(indexPath,2*1024*1024),index=JSON.parse(indexBytes.toString('utf8'));
 assert.equal(sha(indexBytes),selection.indexSha256);assert.equal(index.version,selection.version);assert.equal(index.algorithm,'rgba8-image0.25.8-mip-f32/1');
 const models=Object.keys(index.models).length,total=Object.values(index.blobs).reduce((n,v)=>{assert(Number.isSafeInteger(v.bytes)&&v.bytes>0);return n+v.bytes;},0);
 assert(models>0&&models<=1024&&total<=768*1024*1024);
 if(receipt){assert.equal(receipt.version,index.version);assert.equal(receipt.algorithm,index.algorithm);assert.equal(receipt.models,models);assert.equal(receipt.bytes,total);}
 let before=null;
 if(beforePath){const raw=read(beforePath,64*1024*1024),value=JSON.parse(raw.toString('utf8'));assert(!Object.hasOwn(value,'texturePreparation'));const after=structuredClone(payload);delete after.texturePreparation;assert.deepEqual(after,value,'Only the explicit derived texture selection may differ.');before={path:beforePath,sha256:sha(raw),comparison:'EXACT_JSON_ONLY_TEXTURE_PREPARATION_ADDED'};}
 copyFileSync(packagePath,join(out,'package-after.json'));copyFileSync(indexPath,join(out,'texture-index.json'));
 write('package-evidence.json',{...matrixPackageContract(payload,contract),packagePath,packageSha256:sha(bytes),before,selection,indexSha256:sha(indexBytes),models,uniqueStoredBytes:total,receipt:receipt??'NOT_EXPORTED_BY_NATIVE_PREVIEW_SERVICE',scope:before?'Actual pre/post package bytes retained; strict complete JSON equality except texturePreparation.':'Actual owned Studio process package/index retained. Service does not export its original pre-preparation bytes or receipt; those fields are NOT_CAPTURED, not inferred.'});
}
export function studioPackage({out,ready,executable,contract,write}){
 const command=`@(Get-CimInstance Win32_Process -Filter "ParentProcessId = ${process.pid}" | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine) | ConvertTo-Json -Depth 3 -Compress`;
 const query=spawnSync('powershell',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,encoding:'utf8',timeout:10000,maxBuffer:1024*1024});
 write('studio-process-query.json',{exit:query.status,stdout:query.stdout,stderr:query.stderr});assert.equal(query.status,0);assert.equal(query.stderr.trim(),'');
 const parsed=query.stdout.trim()?JSON.parse(query.stdout):[],rows=Array.isArray(parsed)?parsed:[parsed];
 const selected=rows.filter(r=>r.ExecutablePath&&resolve(r.ExecutablePath).toLowerCase()===resolve(executable).toLowerCase()&&r.CommandLine?.includes(ready.owner));assert.equal(selected.length,1);
 const row=selected[0],match=/--package\s+(?:"([^"]+)"|(\S+))/u.exec(row.CommandLine);assert(match);const packagePath=resolve(match[1]??match[2]),scratch=dirname(packagePath);
 assert.equal(basename(packagePath),'player.json');assert.equal(dirname(scratch).toLowerCase(),resolve(tmpdir()).toLowerCase());assert(basename(scratch).startsWith('aigame-native-preview-'));assert(!relative(scratch,packagePath).startsWith('..'));
 write('process.json',{pid:row.ProcessId,parentPid:row.ParentProcessId,owner:ready.owner,executable,commandLine:row.CommandLine,scratch,scope:'Read-only OS association with the actual service-owned native process.'});
 capturePrepared({out,packagePath,contract,write});
}
