import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

if (!process.versions.electron) {
  const base=resolve('artifacts/engine-functional/r16-gpu-trace-capability');
  mkdirSync(base,{recursive:true});
  const out=mkdtempSync(join(base,'run-'));
  const electron=createRequire(import.meta.url)('electron');
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  const result=spawnSync(electron,[resolve(process.argv[1]),out],{env,windowsHide:true,encoding:'utf8',timeout:60000});
  writeFileSync(join(out,'process.json'),JSON.stringify({pid:result.pid,status:result.status,error:result.error?.message,stdout:result.stdout,stderr:result.stderr,executable:electron,runner:resolve(process.argv[1]),runnerSha256:createHash('sha256').update(readFileSync(process.argv[1])).digest('hex')},null,2));
  process.stdout.write(result.stdout??'');
  if(result.status!==0)process.stderr.write(result.stderr??String(result.error));
  process.exitCode=result.status??1;
} else {
  const {app,BrowserWindow,contentTracing}=await import('electron');
  const out=process.argv[2];app.setPath('userData',join(out,'user-data'));
  const stage=name=>writeFileSync(join(out,'stage.json'),JSON.stringify({name,pid:process.pid,at:Date.now()}));
  stage('registered-ready-callback');
  void app.whenReady().then(async()=>{try {
    stage('ready');
    const window=new BrowserWindow({show:false,width:64,height:64});
    await window.loadURL('data:text/html,<canvas id="c"></canvas><script>document.getElementById("c").getContext("2d").fillRect(0,0,8,8)</script>');
    stage('loaded');
    const timeout=(promise,label)=>{let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(label+'_TIMEOUT')),10000);})]).finally(()=>clearTimeout(timer));};
    const categories=await timeout(contentTracing.getCategories(),'CATEGORIES');
    stage('categories');
    const gpu=await timeout(app.getGPUInfo('basic'),'GPU_BASIC');
    const selected=categories.filter(name=>/gpu|viz|skia|cc[.]|memory-infra/i.test(name));
    writeFileSync(join(out,'capability.json'),JSON.stringify({identity:'r16-gpu-trace-capability/1',status:'OBSERVED',versions:process.versions,categories,selected,gpu,features:app.getGPUFeatureStatus(),limits:'Category availability only, not proof that allocation/resource-lifetime events are emitted. Separate hidden64px window; no Studio runtime, driver/backend/OS changes or memory qualification.',qualification:'NOT_RUN'},null,2));
    console.log(JSON.stringify({output:join(out,'capability.json'),categories:categories.length,selected}));
    window.destroy();app.quit();
  } catch(error) {
    writeFileSync(join(out,'failure.json'),JSON.stringify({error:String(error.stack??error)},null,2));app.exit(1);
  }});
}
