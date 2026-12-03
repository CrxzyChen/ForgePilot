import assert from 'node:assert/strict';
import {fork,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import net from 'node:net';
import {networkFixture} from './fixture.mjs';
import {faultProxy} from './proxy.mjs';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const [bindingPath,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingPath)),exe=resolve(dirname(bindingPath),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(exe),binding.sha256);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
assert.equal(binding.buildProfile,'release');
const out=resolve('artifacts/engine-product/N13','network-ordinary-'+attempt);mkdirSync(out);const write=(n,v)=>writeFileSync(join(out,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
assert.deepEqual(currentNativeProcesses(),[]);
const freshPort=async()=>{const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));return port;};
const waitFor=async(fn,ms=150000)=>{const end=Date.now()+ms;while(!fn()){if(Date.now()>end)throw Error('NETWORK_ORDINARY_TIMEOUT');await new Promise(r=>setTimeout(r,100));}};
const results=[];
try{
 for(const [authorityMode,clientMode,faults]of [['player','studio',true],['studio','player',false]]){
  const name=authorityMode+'-authority-'+clientMode+'-client',folder=join(out,name);mkdirSync(folder);const fixture=networkFixture(join(folder,'project'));
  const typed=spawnSync(process.execPath,[resolve('node_modules/typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--target','es2022','--module','commonjs',join(fixture.root,'scripts/game-sdk.d.ts'),fixture.script],{encoding:'utf8',windowsHide:true});writeFileSync(join(folder,'types.log'),typed.stdout+'\n'+typed.stderr);assert.equal(typed.status,0,typed.stdout+typed.stderr);
  const port=await freshPort(),proxy=faults?await faultProxy(port):null,token=randomBytes(24).toString('hex'),peers=[];
  const launch=(role,mode,address)=>{
   const child=fork(new URL('./peer.mjs',import.meta.url),[exe,fixture.root,join(folder,role),mode],{env:{...process.env,AI_GAME_NETWORK_SESSION:JSON.stringify({version:'network-session/1',role,endpoint:'127.0.0.1:'+address,session:'n13-ordinary',token})},windowsHide:true,stdio:['ignore','pipe','pipe','ipc']});
   const p={child,role,ready:false,tick:0,done:false,exit:null,failed:null,stdout:'',stderr:''};peers.push(p);
   child.stdout.on('data',b=>p.stdout+=b);child.stderr.on('data',b=>p.stderr+=b);child.on('message',m=>{if(m.event==='ready')p.ready=true;if(m.event==='tick')p.tick=m.tick;if(m.event==='done')p.done=true;if(m.event==='failed')p.failed=m.error;});child.on('exit',(code,signal)=>p.exit={code,signal});return p;
  };
  try{
   const authority=launch('authority',authorityMode,port);await waitFor(()=>{assert(!authority.failed,authority.failed);if(authority.exit)throw Error(authority.stderr);return authority.ready});
   const client=launch('client',clientMode,proxy?.port??port);await waitFor(()=>{for(const p of peers){assert(!p.failed,p.failed);if(p.exit)throw Error(p.stderr)}return peers.every(p=>p.tick>=720)});
   for(const p of peers)p.child.send({op:'stop'});await waitFor(()=>peers.every(p=>p.exit),30000);
   for(const p of peers){assert.deepEqual(p.exit,{code:0,signal:null},p.stderr);assert(p.done);}
   const reports=peers.map(p=>JSON.parse(readFileSync(join(folder,p.role,'result.json'))));
   if(faults){assert.equal(proxy.events.filter(e=>e.event==='fault').length,7);assert(reports.every(r=>r.network.work.handshakes>=8));}
   results.push({name,status:'PASS',faults:proxy?.events??[],peers:reports});console.log('PASS',name);
  }finally{
   for(const p of peers){if(!p.exit){if(p.child.connected)p.child.send({op:'stop'});await waitFor(()=>p.exit,35000);}writeFileSync(join(folder,p.role+'-host.log'),p.stdout+'\n'+p.stderr,{flag:'wx'});}
   if(proxy){await proxy.close();writeFileSync(join(folder,'faults.json'),JSON.stringify(proxy.events,null,2)+'\n',{flag:'wx'});}
  }
  const rebind=net.createServer();await new Promise((r,j)=>{rebind.once('error',j);rebind.listen(port,'127.0.0.1',r)});await new Promise(r=>rebind.close(r));results.at(-1).listenerRetired=true;
 }
 assert.deepEqual(currentNativeProcesses(),[]);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 write('result.json',{status:'PASS',binarySha256:sha(exe),sourcesUnchanged:true,cases:results,scope:'Two real ordinary processes per case; Player/Studio each authority/client; TCP fault relay exercises frame loss/order/duplicate/stale/malformed/oversized/role, reconnect, SDK and actual presentation. No physical network/performance qualification.'});
}catch(error){write('failure.json',{status:'FAIL',error:String(error),stack:error.stack,completed:results});throw error;}
