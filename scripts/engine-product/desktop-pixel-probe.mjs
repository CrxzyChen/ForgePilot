import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
export async function openDesktopPixelProbe(pid,executable,stderrPath){
 const child=spawn('python',['-u',resolve('scripts/engine-product/owned-desktop-pixel.py'),String(pid),executable],{windowsHide:true,stdio:['pipe','pipe','pipe']});
 let buffer='',stderr='',pending,readyResolve,readyReject,identity,next=0,terminal;
 const ready=new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject;});
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>{terminal={code,signal};const error=Error('DESKTOP_PIXEL_PROBE_EXIT:'+code+':'+stderr);readyReject(error);pending?.reject(error);pending=undefined;resolve(terminal);}));
 child.stderr.setEncoding('utf8');child.stderr.on('data',chunk=>{stderr+=chunk;if(stderr.length>65536){stderr=stderr.slice(0,65536);child.kill();}});
 child.on('error',error=>{readyReject(error);pending?.reject(error);});
 child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
  try {buffer+=chunk;assert(buffer.length<=131072);let end;while((end=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,end);buffer=buffer.slice(end+1);if(!line.trim())continue;const value=JSON.parse(line);if(!identity){assert.equal(value.ready,true);assert.equal(value.pid,pid);identity=value;readyResolve();}else{assert(pending);assert.equal(value.id,pending.id);const owned=pending;pending=undefined;owned.resolve(value);}}}
  catch(error){readyReject(error);pending?.reject(error);pending=undefined;child.kill();}
 });
 let startupTimer;try {await Promise.race([ready,new Promise((_,reject)=>{startupTimer=setTimeout(()=>reject(Error('DESKTOP_PIXEL_PROBE_START_TIMEOUT')),5000);})]);}catch(error){child.kill();await exited;writeFileSync(stderrPath,stderr);throw error;}finally{clearTimeout(startupTimer);}
 return {identity,capture(rect){assert(!pending&&!terminal);const id=++next;assert(id<=16000);return new Promise((resolve,reject)=>{pending={id,resolve,reject};child.stdin.write(JSON.stringify({id,...rect})+'\n',error=>{if(error){pending?.reject(error);pending=undefined;}});});},async close(){child.stdin.end();let timer;try{const result=await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>{child.kill();resolve(null);},5000);})]);if(!result){await exited;throw Error('DESKTOP_PIXEL_PROBE_FORCED_EXIT');}writeFileSync(stderrPath,stderr);return{...identity,exit:result};}finally{clearTimeout(timer);}}};
}
