import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,cpSync} from 'node:fs';
import {resolve,join,dirname,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {NativeSessionHost} from '../studio/workspace/session-host-service.ts';
import {SAVE_EVOLUTION_SOURCE_DEBUG} from '../studio/contracts/save-evolution-debug.ts';
const [bindingArg,sourceArg,attempt]=process.argv.slice(2);assert(bindingArg&&sourceArg&&attempt);
const b=resolve('artifacts/engine-product/N16/01-save-evolution-debug'),out=join(b,attempt);mkdirSync(out);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
assert.equal(sha(exe),binding.sha256);
const candidate=JSON.parse(readFileSync(join(b,'sources-candidate-01.json'))),sources={...candidate.native,...candidate.host,'scripts/check-n16-save-evolution-debug-persistence.mjs':sha('scripts/check-n16-save-evolution-debug-persistence.mjs')};
for(const[p,h]of Object.entries(sources))assert.equal(sha(p),h,p);
writeFileSync(join(out,'check-sources.json'),JSON.stringify(sources,null,2));
const root=join(out,'project'),origin=resolve(sourceArg);cpSync(origin,root,{recursive:true,filter:p=>!relative(origin,p).split(sep).some(x=>['.aigame','out','.git','.ai','.codex','.agents'].includes(x))});
const input=(action,value)=>({action,phase:'value',value});const rows=[];
try{
 for(const [operation,frames]of [['save',[[input('input:save',1)],[]]],['load',[[input('input:load',1)],[]]],['scene',[[input('input:progress',1)],[input('input:progress',2)],[]]]]){
  const slots=join(out,operation);mkdirSync(slots);const file=join(slots,'campaign.json');writeFileSync(file,'sentinel: must reject before reading an existing slot');const before=sha(file);
  const host=await NativeSessionHost.open(root,exe,{observe:true,scriptDebug:'native-script-debug/1',saveEvolutionDebug:SAVE_EVOLUTION_SOURCE_DEBUG,persistence:{root:slots,gameId:'n16:proof'}});
  try{
   const identity=await host.observe([]),report=await host.advancePersistent(frames);
   writeFileSync(join(out,operation+'-report.json'),JSON.stringify(report,null,2));
   assert.equal(report.persistence.length,1,JSON.stringify(report));assert.equal(report.persistence[0].status,'failed');assert.equal(report.persistence[0].code,'SCRIPT_DEBUG_RESTART_REQUIRED');
   assert.equal((await host.observe([])).session,identity.session);assert.notEqual(report.status,'replaced');assert.equal(sha(file),before);assert.deepEqual(readdirSync(slots),['campaign.json']);
   rows.push({operation,status:'PASS',report});
  }finally{await host.close();}
 }
 await NativeSessionHost.shutdownIdleWorkers();for(const[p,h]of Object.entries(sources))assert.equal(sha(p),h,p);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',rows},null,2));console.log(JSON.stringify({status:'PASS',out,cases:rows.length}));
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({rows,error:String(error),stack:error.stack},null,2));throw error;}
