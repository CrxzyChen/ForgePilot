import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-preview-integration-'));
const preparedFile=resolve(process.argv[2]),prepared=JSON.parse(readFileSync(preparedFile,'utf8'));
for(const [path,hash] of Object.entries(prepared.hashes))assert.equal(hashFile(path),hash,path);
const sourceFiles=execFileSync('rg',['--files','crates','studio','schemas'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/u).filter(p=>/\.(?:rs|ts|tsx|json|wgsl|toml)$/u.test(p));
const paths=[...sourceFiles,'Cargo.toml','Cargo.lock','package-lock.json','target/release/ai-game-player.exe',import.meta.filename,preparedFile];
const hashes=Object.fromEntries(paths.map(p=>[resolve(p),hashFile(p)]));
const report={identity:'native-preview-integration/1',status:'RUNNING',hashes,cases:[],priorFailureBaselines:['native-preview-input-persistence-JCcF72','native-preview-input-persistence-E5eAcm','native-preview-input-persistence-VEOdDl','native-preview-input-persistence-M39kID','native-preview-input-persistence-Rfcrxl'].map(p=>'artifacts/engine-product/N08/'+p+'/result.json'),qualification:'NOT_RUN_INPUT_LATENCY_AND_60HZ'};
function run(name,args,expected){const result=spawnSync(process.execPath,args,{encoding:'utf8',windowsHide:true,timeout:180000,maxBuffer:8*1024*1024});writeFileSync(join(out,name+'.stdout'),result.stdout??'');writeFileSync(join(out,name+'.stderr'),result.stderr??'');assert.equal(result.status,0,name+':'+result.stdout+result.stderr);const summary=JSON.parse(result.stdout.trim().split(/\r?\n/u).at(-1));assert.equal(summary.status,expected);const directory=summary.out??summary.output;const path=join(directory,'result.json'),evidence=JSON.parse(readFileSync(path,'utf8'));assert(evidence.cases.length>0&&evidence.cases.every(c=>c.status==='PASS'));report.cases.push({name,status:'PASS',path,sha256:hashFile(path),coverage:evidence.cases.map(c=>c.name)});return directory;}
try{
 run('native-protocol',['scripts/engine-product/check-native-game-host.mjs'],'PASS_LIFECYCLE_NOT_PERFORMANCE');
 run('preview-service',['scripts/engine-product/check-native-preview-service.mjs'],'PASS_LIFECYCLE_NOT_PERFORMANCE');
 const input=run('input-persistence',['scripts/engine-product/check-native-preview-input-persistence.mjs'],'PASS_INPUT_FOCUS_SCENE_PERSISTENCE_NOT_LATENCY');
 run('scene-admission',['scripts/engine-product/check-native-preview-scene-selection.mjs',join(input,'project')],'PASS');
 for(const capture of process.argv.slice(3)){
  const path=resolve(capture),evidence=JSON.parse(readFileSync(path,'utf8'));
  assert.equal(evidence.status,'PASS_ORDINARY_LIFECYCLE_NOT_PERFORMANCE');assert(evidence.cases.every(c=>c.status==='PASS'));assert.deepEqual(evidence.retirement.alive,[]);assert(!evidence.forcedCleanup);
  report.cases.push({name:'studio:'+relative(dirname(preparedFile),path),status:'PASS',path,sha256:hashFile(path),coverage:evidence.cases.map(c=>c.name)});
 }
 assert.equal(report.cases.length,6);
 for(const [path,hash] of Object.entries(hashes)){assert.equal(hashFile(path),hash,path);const target=join(out,'sources',relative(resolve('.'),path));mkdirSync(dirname(target),{recursive:true});copyFileSync(path,target);}
 report.status='PASS_INTEGRATION_NOT_PERFORMANCE';
}catch(error){report.status='FAIL';report.error=String(error.stack??error);process.exitCode=1;}
finally{writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({out,status:report.status,error:report.error}));}
