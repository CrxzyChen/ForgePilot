import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {appendFileSync,mkdirSync,writeFileSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {readJson} from './evidence.ts';

const prefixPath=resolve(process.argv[2]??'');
assert.equal(readJson(prefixPath).status,'SCOPED_COMPLETED_PREFIX_VERIFIED_FULL_COLLECTION_INCOMPLETE');
const base=resolve('artifacts/engine-functional/r17-workbench-capture-pair-recovery-v1');
mkdirSync(base,{recursive:true});
const stem='remaining-'+new Date().toISOString().replaceAll(/[:.]/g,'-');
const command=[resolve('scripts/engine/measure-r17-capture-pair-remainder.mjs'),'remaining',
  resolve('artifacts/engine-functional/r17-workbench-capture-cost-pair-v3/revision-xjz6c0sy/revision.json'),
  resolve('artifacts/engine-functional/r17-workbench-capture-cost-pair-v3/pilot-verified-qihscf5t/verification.json'),prefixPath];
const write=(name,value)=>{
  const target=join(base,stem+'-'+name+'.json'),temporary=target+'.tmp';
  writeFileSync(temporary,JSON.stringify(value,null,2)+'\n');renameSync(temporary,target);
};
const child=spawn(process.execPath,command,{windowsHide:true,stdio:['ignore','pipe','pipe']});
const before={pid:child.pid,wrapperPid:process.pid,startedUtc:new Date().toISOString(),command:[process.execPath,...command]};
write('driver',before);console.log(JSON.stringify({driver:join(base,stem+'-driver.json'),...before}));
for(const[k,stream]of[['stdout',child.stdout],['stderr',child.stderr]])stream.on('data',b=>{
  appendFileSync(join(base,stem+'-'+k+'.txt'),b);(k==='stdout'?process.stdout:process.stderr).write(b);
});
child.once('error',error=>{write('spawn-error',{error:String(error)});process.exitCode=1;});
child.once('close',(code,signal)=>{
  const result={...before,finishedUtc:new Date().toISOString(),exitCode:code,signal};
  write('exit',result);console.log(JSON.stringify({exit:join(base,stem+'-exit.json'),...result}));process.exitCode=code===0?0:1;
});
