import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {hashFile} from './evidence.ts';

const requestPath=resolve(process.argv[2]),request=JSON.parse(readFileSync(requestPath,'utf8'));
const controlMode=process.argv[3]==='--no-wpr';
assert(controlMode||process.argv.length===3,'Only explicit --no-wpr control or actual recorder accepted');
assert.equal(request.identity,'r16-studio-wpr-window/1');
const out=dirname(requestPath);
for(const [p,h]of Object.entries(request.hashes))assert.equal(hashFile(p),h,p);
if(!controlMode){
 const state=JSON.parse(readFileSync(join(request.control,'state.json'),'utf8'));
 assert.equal(state.state,'ARMED');assert.equal(state.nonce,request.nonce);assert.equal(state.requestSha256,hashFile(requestPath));
 const observer=resolve('scripts/engine/probe-r16-process-identity.py');
 const live=spawnSync('python',['-X','utf8',observer,String(state.pid),state.birth],{encoding:'utf8',windowsHide:true,timeout:15000});
 assert.equal(live.status,0,live.stderr);const observed=JSON.parse(live.stdout);assert.equal(observed.status,'IDENTITY_VERIFIED');assert.equal(observed.actualBirth,state.birth);
 writeFileSync(join(out,'recorder-live.json'),JSON.stringify(observed,null,2));
}
const env={...process.env,R16_WPR_CAPTURE:controlMode?'0':'1'};delete env.ELECTRON_RUN_AS_NODE;
for(const key of Object.keys(env))if(key.startsWith('AIGAME_STUDIO_')&&key.includes('GATE'))delete env[key];
const child=spawn(request.electron,[request.entry,request.config],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>stderr+=b);
const timer=setTimeout(()=>child.kill(),180000);
const exit=await new Promise((yes,no)=>{child.once('close',yes);child.once('error',no);}).finally(()=>clearTimeout(timer));
writeFileSync(join(out,controlMode?'control-process.json':'capture-process.json'),JSON.stringify({exit,stdout,stderr,controlMode},null,2));
const result=JSON.parse(readFileSync(join(out,'result.json'),'utf8'));
assert.equal(exit,0,JSON.stringify(result));assert.equal(result.status,'PASS');assert.deepEqual(result.errors,[]);
for(const [p,h]of Object.entries(request.hashes))assert.equal(hashFile(p),h,p);
if(!controlMode){const capture=JSON.parse(readFileSync(join(request.control,'result.json'),'utf8'));assert.equal(capture.status,'RECORDED_NOT_QUALIFIED');assert.equal(capture.failure,null);}
console.log(JSON.stringify({status:controlMode?'CONTROL_PASS_NO_ETL':'CAPTURED_NOT_QUALIFIED',request:requestPath,result:join(out,'result.json'),qualification:'NOT_RUN'}));
