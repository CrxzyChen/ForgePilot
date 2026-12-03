import childProcess from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const config=JSON.parse(readFileSync(process.argv[2],'utf8')), original=childProcess.spawn;
childProcess.spawn=function(...args){
  const beforeUnixMs=Date.now(), child=original.apply(this,args);
  if(Array.isArray(args[1])&&args[1].includes('--project')){
    appendFileSync(config.events,JSON.stringify({kind:'mcp-spawn',pid:child.pid,executable:String(args[0]),args:args[1],beforeUnixMs,afterUnixMs:Date.now()})+'\n');
    child.once('close',(code,signal)=>appendFileSync(config.events,JSON.stringify({kind:'mcp-close',pid:child.pid,code,signal,unixMs:Date.now()})+'\n'));
  }
  return child;
};
syncBuiltinESMExports();
const input=createInterface({input:process.stdin});
const command=()=>new Promise(resolve=>input.once('line',line=>resolve(JSON.parse(line).command)));
console.log(JSON.stringify({phase:'observer-actor-ready',pid:process.pid,performanceTimeOrigin:performance.timeOrigin,performanceNow:performance.now(),unixMs:Date.now()}));
if(await command()!=='run')throw Error('Expected run');
process.argv=[process.execPath,config.actor,...config.actorArgs];
try{await import(pathToFileURL(config.actor).href);}catch(error){console.error(error);process.exitCode=1;}
console.log(JSON.stringify({phase:'observer-actor-done',exitCode:process.exitCode??0,pid:process.pid,performanceNow:performance.now(),unixMs:Date.now()}));
if(await command()!=='stop')throw Error('Expected stop');
Object.assign(childProcess,{spawn:original});syncBuiltinESMExports();input.close();
process.exit(process.exitCode??0);
