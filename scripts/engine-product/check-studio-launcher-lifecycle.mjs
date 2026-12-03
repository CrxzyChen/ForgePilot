import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const buildPath=resolve(process.argv[2]),build=JSON.parse(readFileSync(buildPath,'utf8'));
assert.equal(build.status,'BUILT_NOT_QUALIFIED');
for(const [p,h]of Object.entries(build.hashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(build.executable),build.binarySha256);assert.equal(hashFile(build.releaseExecutable),build.releaseSha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/launcher-lifecycle-'));
const electron=resolve('node_modules/electron/dist/electron.exe'),entry=join(out,'中文 entry.mjs');
writeFileSync(entry,`import {app} from 'electron';import {writeFileSync} from 'node:fs';
app.setPath('userData',process.env.N08_USER_DATA);app.whenReady().then(()=>{writeFileSync(process.env.N08_REPLY,JSON.stringify({pid:process.pid,bootstrap:process.env.AIGAME_STUDIO_BOOTSTRAP_PID,nodeMode:process.env.ELECTRON_RUN_AS_NODE??null,flags:app.commandLine.getSwitchValue('js-flags'),argv:process.argv,versions:process.versions}));app.exit(Number(process.env.N08_EXIT));});
`);
const artifacts=[entry];
async function launch(name,executable,args,env={}){
  const child=spawn(executable,args,{env:{...process.env,NODE_OPTIONS:'',NODE_PATH:'',...env},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',forced=false;
  child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  const timeout=setTimeout(()=>{forced=true;child.kill();},30000);
  const exit=await new Promise((yes,no)=>{child.once('error',no);child.once('close',(code,signal)=>yes({code,signal}));}).finally(()=>clearTimeout(timeout));
  const record={name,pid:child.pid,executable,args,...exit,stdout,stderr,forced};
  const path=join(out,name+'-process.json');writeFileSync(path,JSON.stringify(record,null,2));artifacts.push(path);
  assert.equal(forced,false);assert.equal(exit.signal,null);return record;
}
await runEngineGate('N08','engine-product-development/1','studio-launcher-lifecycle','ACTUAL_STARTUP_ARGUMENTS_FAILURE_AND_EXIT_NOT_QUALIFICATION',[
  ...[0,73].map(code=>({id:'actual-gui-child-exit-'+code+'-and-unicode-arguments',async run(){
    const reply=join(out,'exit-'+code+'.json'),tail=['中文 folder/file','value "quoted"','trailing\\'];
    const result=await launch('exit-'+code,build.executable,['--development',electron,entry,...tail],
      {ELECTRON_RUN_AS_NODE:'1',N08_REPLY:reply,N08_EXIT:String(code),N08_USER_DATA:join(out,'user-data-'+code)});
    assert.equal(result.code,code,result.stderr);artifacts.push(reply);const value=JSON.parse(readFileSync(reply,'utf8'));
    assert.notEqual(value.pid,result.pid);assert.equal(value.bootstrap,String(result.pid));assert.equal(value.nodeMode,null);
    assert.equal(value.flags,'--max-semi-space-size=4');assert.deepEqual(value.argv.slice(-3),tail);assert(value.versions.electron);
    return {receipt:reply,launcherPid:result.pid,runtimePid:value.pid,exit:code,automaticRestart:false};
  }})),
  {id:'structured-rejection-no-fallback-and-release-development-disabled',async run(){
    const cases=[
      ['missing-runtime',build.executable,['--development',join(out,'absent.exe'),entry],'STUDIO_LAUNCH_RUNTIME_MISSING'],
      ['missing-entry',build.executable,['--development',electron,join(out,'absent.mjs')],'STUDIO_LAUNCH_ENTRY_MISSING'],
      ['relative-entry',build.executable,['--development',electron,'relative.mjs'],'STUDIO_LAUNCH_ABSOLUTE_PATH_REQUIRED'],
      ['missing-flags',build.executable,['--development',electron,entry,'--js-flags'],'STUDIO_LAUNCH_JS_FLAGS_VALUE'],
      ['release-development',build.releaseExecutable,['--development',electron,entry],'STUDIO_LAUNCH_DEVELOPMENT_DISABLED'],
      ['missing-sibling',build.executable,[],'STUDIO_LAUNCH_RUNTIME_MISSING'],
    ];
    for(const [name,exe,args,code]of cases){const result=await launch(name,exe,args);assert.equal(result.code,1);assert.equal(result.stdout,'');
      assert.deepEqual(JSON.parse(result.stderr),{version:'studio-launch-error/1',code,nativeCode:null});}
    return {cases:cases.length,structured:true,fallback:false};
  }},
],[process.argv[1],buildPath,...Object.keys(build.hashes),build.executable,build.releaseExecutable,electron,entry,
  'docs/development/contracts/N08-STUDIO-STARTUP-CAPACITY.md'],()=>artifacts);
console.log(JSON.stringify({out}));
