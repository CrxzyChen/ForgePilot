import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createWriteStream,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {hashFile,readJson} from './evidence.ts';

const manifestPath=process.argv[2],manifest=readJson(manifestPath);
for(const name of process.argv.slice(3)){
 const actor=manifest.actors.find(a=>a.name===name);assert(actor,name);
 const derived=manifest.derived.find(a=>a.path===actor.path);assert.equal(hashFile(actor.path),derived.sha256);
 const log=join(dirname(manifestPath),name+'-execution.log'),stream=createWriteStream(log);
 const startedAt=new Date().toISOString();
 const child=spawn(process.execPath,[actor.path,...actor.args],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,AIGAME_COMPUTE_SERVICE_DIRECTORY:actor.computeDirectory}});
 child.stdout.pipe(stream,{end:false});child.stderr.pipe(stream,{end:false});
 const exit=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',(code,signal)=>resolve({code,signal}));});
 await new Promise(resolve=>stream.end(resolve));
 const receipt={name,actor:actor.path,actorSha256:hashFile(actor.path),args:actor.args,computeDirectory:actor.computeDirectory,pid:child.pid,startedAt,endedAt:new Date().toISOString(),...exit,log,logSha256:hashFile(log)};
 writeFileSync(join(dirname(manifestPath),name+'-execution.json'),JSON.stringify(receipt,null,2));
 console.log(JSON.stringify(receipt));console.log(readFileSync(log,'utf8').slice(-2400));
 assert.equal(exit.code,0,name);
}
