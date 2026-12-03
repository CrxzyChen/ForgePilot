// N12-01 functional acceptance on the actual release binary and ordinary template.
// No inspection feature, quality/budget override, performance or device qualification.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import Ajv from 'ajv';
import { composeProject } from '../../../studio/project/template-composer.ts';
import { NativePreviewService } from '../../../studio/workspace/native-preview-service.ts';
import { NativeGameHostClient } from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import { prepareNativeTextures } from '../../../studio/workspace/native-texture-preparation.ts';

const [bindingArgument, attempt] = process.argv.slice(2);
assert(bindingArgument && /^[a-z0-9-]+$/.test(attempt));
const bindingPath = resolve(bindingArgument), binding = JSON.parse(readFileSync(bindingPath, 'utf8'));
assert.equal(binding.buildProfile, 'release');
const executable = resolve(dirname(bindingPath), binding.executable);
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
assert.equal(sha(executable), binding.sha256);
for (const [path, hash] of Object.entries(binding.sources)) assert.equal(sha(path), hash, path);
const out = resolve('artifacts/engine-product/N12', `capabilities-ordinary-${attempt}`);
mkdirSync(out); // Never overwrite a failed attempt.
const write = (name, value) => writeFileSync(join(out, name), JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
const hostSources=()=>{
  const code="import sys,json;from pathlib import Path;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources,sha;files=host_sources();files.update({p.as_posix():sha(p) for p in Path('templates').rglob('*') if p.is_file()});files['scripts/engine-product/capabilities/ordinary.mjs']=sha('scripts/engine-product/capabilities/ordinary.mjs');print(json.dumps(files,sort_keys=True))";
  const result=spawnSync('python',['-c',code],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024});
  assert.equal(result.status,0,result.stderr);return JSON.parse(result.stdout);
};
const hostBefore=hostSources();write('source-inputs.json',hostBefore);
const ajv = new Ajv({allErrors:true, strict:false});
const validateProfile = ajv.compile(JSON.parse(readFileSync('schemas/engine-capability-profile.json','utf8')));
const query = spawnSync(executable, ['--engine-capabilities'], {encoding:'utf8', windowsHide:true, timeout:30000});
write('query.json', {status:query.status, stdout:query.stdout, stderr:query.stderr});
assert.equal(query.status,0); assert.equal(query.stderr,'');
const profile = JSON.parse(query.stdout);
const profileDigest=createHash('sha256').update(JSON.stringify(profile)).digest('hex');
assert(validateProfile(profile), JSON.stringify(validateProfile.errors));
assert.equal(profile.deviceObservation,'NOT_PROBED');
assert.equal(profile.build.configuration,'release');
assert.match(profile.build.sourceSha256,/^[a-f0-9]{64}$/);
assert.equal(new Set(profile.capabilities.map(f=>f.id)).size,profile.capabilities.length);
write('profile.json',profile);
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const required={id:'server:text-basic',contract:1,fallback:'reject'};
const cases=[
  {id:'satisfied', features:[required,{id:'server:rendering-basic',contract:1,fallback:'reject'}]},
  {id:'missing', features:[{id:'test:n12-missing-capability',contract:1,fallback:'reject'}],error:'ENGINE_CAPABILITY_UNKNOWN'},
  {id:'disabled', features:[required,{id:'test:n12-missing-capability',contract:1,fallback:'disable'}]},
  {id:'version-conflict', features:[{...required,contract:2}],error:'ENGINE_CAPABILITY_VERSION_CONFLICT'},
];
const results=[];
const bounded=async(p,ms)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error(`Timeout ${ms}`)),ms);})]);}finally{clearTimeout(t);}};
const pause=()=>new Promise(r=>setTimeout(r,250));
const parseLines=text=>text.split(/\r?\n/).flatMap(line=>{try{return[JSON.parse(line)];}catch{return[];}});
function receipt(text,row) {
  const lines=parseLines(text), session=lines.find(v=>v.version==='engine-capability-session/1');
  assert(session,'Actual ordinary execution owner must emit its admission');
  assert.deepEqual(session.profile,profile);
  assert.match(session.admission.profileSha256,/^[a-f0-9]{64}$/);
  assert.equal(session.admission.profileSha256,profileDigest);
  assert(session.admission.sourceRevision.length>0);
  assert.equal(session.admission.selections.length,row.features.length);
  for(let i=0;i<row.features.length;i++){
    const selection=session.admission.selections[i], request=row.features[i];
    assert.equal(selection.id,request.id); assert.equal(selection.requestedContract,request.contract);
    const disabled=row.id==='disabled' && request.id==='test:n12-missing-capability';
    assert.equal(selection.enabled,!disabled); assert.equal(selection.reason,disabled?'UNKNOWN':'SELECTED');
    assert.equal(selection.selectedContract,disabled?null:request.contract);
  }
  const live=lines.find(v=>v.version==='engine-capability-profile/1');
  assert(live,'Actual Rendering/Platform device snapshot missing');
  assert(validateProfile(live),JSON.stringify(validateProfile.errors));
  assert.equal(live.build.sourceSha256,profile.build.sourceSha256);
  assert.match(live.deviceObservation,/^OPENED:generation:\d+$/); assert(!live.backend.startsWith('compiled-'));
  return {admission:session.admission,liveProfile:live};
}
try {
  for (const row of cases) for (const mode of ['player','studio']) {
    const label=`${row.id}-${mode}`, folder=join(out,label);mkdirSync(folder);
    const root=join(folder,'project');mkdirSync(root);
    composeProject({destination:root,templateRoot:resolve('templates'),name:label,namespace:'n12-capabilities',engineVersion:'0.4.0-preview.1',preset:'empty-2d'});
    const manifestPath=join(root,'scripts/runtime.json'), manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
    manifest.capabilities={version:'engine-capability-requirements/1',features:row.features};
    writeFileSync(manifestPath,JSON.stringify(manifest));
    let observed=null, error=null, retired=false, service, child, client, exit, stderr='', worker;
    try {
      if(mode==='studio') {
        service=new NativePreviewService({projectRoot:root,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames:512,directory:folder}});
        const ready=await bounded(service.execute('player.preview.start',{quality:'high'}),120000);
        assert(!row.error,'Expected admission rejection'); assert.equal(ready.status,'running'); assert.equal(ready.renderQuality,'high');
        let status=ready; const deadline=Date.now()+12000;
        while(status.tick<3 && Date.now()<deadline) {await pause();status=await service.execute('player.preview.status',{});}
        assert(status.tick>=3 && !status.error);
        const stopped=await service.execute('player.preview.stop',{});
        assert.equal(stopped.status,'stopped');assert.equal(stopped.forced,false);assert.equal(stopped.processRetired,true);
        const log=readdirSync(folder).find(p=>p.endsWith('.stderr.log'));assert(log);
        stderr=readFileSync(join(folder,log),'utf8');
        observed={ready,status,stopped,...receipt(stderr,row)};retired=true;
      } else {
        const scratch=join(folder,'stage');mkdirSync(scratch);
        await bounded(new Promise((accept,reject)=>{
          worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable,uiFontPath}});
          worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject);
          worker.once('exit',c=>{if(c!==0)reject(Error(`Preparation exit ${c}`));});
        }),90000);
        const packagePath=join(scratch,'player.json');await prepareNativeTextures(executable,packagePath);
        const owner='preview:n12-'+row.id;
        child=spawn(executable,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves')],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
        child.stderr.on('data',b=>{stderr+=b.toString();assert(stderr.length<8*1024*1024);});
        exit=new Promise((accept,reject)=>{child.once('close',(code,signal)=>accept({code,signal}));child.once('error',reject);});
        client=new NativeGameHostClient(child,owner);
        const ready=await client.ready; assert(!row.error,'Expected admission rejection');assert.equal(ready.renderQuality,'high');
        let status=ready;const deadline=Date.now()+12000;
        while(status.tick<3 && Date.now()<deadline){await pause();status=(await client.request('read-state')).state;}
        assert(status.tick>=3 && !status.failed);const closed=await client.request('close');
        const terminal=await bounded(exit,15000);assert.deepEqual(terminal,{code:0,signal:null});
        observed={ready,status,closed,terminal,...receipt(stderr,row)};retired=true;
      }
    } catch(reason) {
      error=String(reason);
      if(!row.error) throw reason;
      // Startup rejection precedes READY. Preserve the existing generic transport
      // failure; the actual admission code is carried by the process diagnostic.
      if(service){
        const status=service.snapshot();assert.equal(status.processRetired,true);assert.equal(status.status,'failed');assert.equal(status.forced,false);
        const log=readdirSync(folder).find(p=>p.endsWith('.stderr.log'));
        if(log)stderr=readFileSync(join(folder,log),'utf8');
        observed={rejected:status};
      }
      if(child){const terminal=await bounded(exit,15000);assert.notEqual(terminal.code,0);assert.equal(terminal.signal,null);observed={rejected:terminal,transportError:reason.code??null};}
      if(!(error+'\n'+stderr).includes(row.error))throw reason;
      error += '\n'+stderr;
      assert(!parseLines(stderr).some(v=>v.version==='engine-capability-session/1'));
      retired=!child || child.exitCode!==null;
      assert(retired);assert.equal(observed?.rejected?.renderQuality??null,null);
    } finally {
      if(service) await service.dispose();
      if(worker) await worker.terminate();
      client?.detach();
      if(child && child.exitCode===null){child.kill();if(exit)await bounded(exit,15000);}
      writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});
    }
    assert(retired);if(row.error)assert(error?.includes(row.error));else assert.equal(error,null);
    results.push({case:row.id,mode,status:'PASS',error,retired,observed});write(label+'.json',results.at(-1));
    console.log('PASS',label);
  }
  assert.equal(sha(executable),binding.sha256);
  for(const [path,hash] of Object.entries(binding.sources))assert.equal(sha(path),hash,path);
  assert.deepEqual(hostSources(),hostBefore);
  write('result.json',{status:'PASS',binding:bindingArgument,binarySha256:binding.sha256,sourceSha256:profile.build.sourceSha256,scriptSha256:sha(new URL(import.meta.url)),hostAndTemplateSourcesUnchanged:true,sourceInputsSha256:sha(join(out,'source-inputs.json')),cases:results,performance:'NOT_QUALIFIED',deviceValidation:'NOT_QUALIFIED',scope:'Real release, template composer, ordinary Player and Studio NativePreviewService. Functional admission only; not Workbench UI, hardware input, new platform or performance acceptance.'});
} catch(reason) {
  write('failure.json',{status:'FAIL',error:String(reason),stack:reason.stack,completed:results});throw reason;
}
