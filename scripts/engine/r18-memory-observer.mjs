import assert from 'node:assert/strict';
import {spawn, execFileSync} from 'node:child_process';
import {existsSync, writeFileSync, renameSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {hashFile, readJson} from './evidence.ts';

const method = resolve('docs/testing/R18-MEMORY-v3-CONTINUOUS-v2.json');
const sampler = resolve('scripts/engine/observe-r18-owned-memory-timeline.py');
const identity = 'r18-owned-memory-timeline/1';
const delay = ms => new Promise(r => setTimeout(r, ms));
export const memoryInputs = [method, sampler, resolve('scripts/engine/r18-memory-observer.mjs'),
  resolve('scripts/engine/r18-native-owner.py'), resolve('docs/design/ENGINE-MEMORY-ACCEPTANCE-v3.json')];

/** The sidecar is outside the product tree. It is started before actor warmup. */
export async function startMemoryObserver({pid, folder, host, preset, preflight, inputs}) {
  const config = readJson(method);
  assert(config.hosts[host]);
  const owner = JSON.parse(execFileSync('python', ['-X', 'utf8', 'scripts/engine/r18-native-owner.py', String(pid)],
    {encoding:'utf8', windowsHide:true, timeout:10000}));
  const output = join(folder, 'native-memory');
  const receipt = join(folder, 'memory-observation.json');
  const hashes = Object.fromEntries([...new Set([...inputs, ...memoryInputs])].map(p => [resolve(p),hashFile(p)]));
  const state = {identity:'r18-memory-observation/1', host, preset, preflight, owner,
    preparedAtUnixMs:Date.now(), method:{path:method,sha256:hashFile(method)}, hashes,
    qualification:'NOT_RUN', formalAdmission:false, status:'STARTING'};
  const save = () => {writeFileSync(receipt+'.tmp',JSON.stringify(state,null,2));renameSync(receipt+'.tmp',receipt);};
  save();
  const child = spawn('python',['-X','utf8',sampler,String(pid),owner.birth,output],
    {windowsHide:true,stdio:['ignore','pipe','pipe']});
  let finished = false, log = '';
  const exit = new Promise((resolve,reject) => {child.once('error',reject);child.once('close',(code,signal)=>{finished=true;resolve({code,signal});});});
  for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{if(log.length<65536)log+=b;});
  let stopped = false;
  async function stop() {
    if(stopped)return receipt;
    stopped=true;
    if(existsSync(output))writeFileSync(join(output,'stop.json'),JSON.stringify({identity,rootPid:pid,rootBirth:owner.birth}));
    const timer=setTimeout(()=>child.kill(),10000);
    try{state.observerExit=await exit;}finally{clearTimeout(timer);}
    state.log=log;
    const final=join(output,'final.json');
    if(existsSync(final))state.native={path:final,sha256:hashFile(final)};
    state.changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);
    state.status=state.observerExit.code===0&&state.native&&state.changedInputs.length===0?'RECORDED':'FAILED';
    save();return receipt;
  }
  try{
    const until=performance.now()+10000;
    while(!existsSync(join(output,'ready.json'))&&!finished&&performance.now()<until)await delay(25);
    assert(existsSync(join(output,'ready.json')),'NATIVE_OBSERVER_READY_TIMEOUT');
    assert.equal(readJson(join(output,'ready.json')).status,'MEASURED');
    state.status='OBSERVING';save();
  }catch(e){await stop();throw e;}
  return {receipt, async begin(warmup) {
    assert(!state.window && warmup.frames===600,'FIXED_WARMUP_REQUIRED');
    const snapshot=JSON.parse(execFileSync('python',['-X','utf8','scripts/engine/r18-native-owner.py','snapshot',String(pid),owner.birth],
      {encoding:'utf8',windowsHide:true,timeout:10000}));
    assert.equal(snapshot.status,'MEASURED');
    state.cohort=snapshot.observation;
    state.persistentOwners=state.cohort.processes.filter(p=>p.pid===pid||!config.finiteHelperNames.includes(p.name.toLowerCase()))
      .map(p=>({pid:p.pid,birth:p.birthFileTime100ns}));
    state.warmup=warmup;state.window={beginUnixMs:Date.now()};save();
  }, end(events, elapsedMs) {
    assert(state.window && !state.window.endUnixMs);
    state.window.endUnixMs=Date.now();state.window.elapsedMs=elapsedMs;state.events=events;save();
  }, stop, retire() {
    assert(stopped && state.native,'SEALED_OBSERVER_REQUIRED');
    const owners=readJson(state.native.path).processes.map(p=>({pid:p.pid,birth:p.birth}));
    const path=join(folder,'native-observed-owners.json');writeFileSync(path,JSON.stringify(owners));
    state.retirement=JSON.parse(execFileSync('python',['-X','utf8','scripts/engine/r18-native-owner.py','retirement',path],
      {encoding:'utf8',windowsHide:true,timeout:20000}));
    assert.equal(state.retirement.status,'OBSERVED_OWNERS_RETIRED');
    assert.equal(state.retirement.checked,owners.length);assert.deepEqual(state.retirement.alive,[]);
    state.retiredOwnerIdentities={path,sha256:hashFile(path)};save();
  }};
}

/** Count ordinary completed render publications, not tick advances or RAFs. */
export async function warmStudio(evaluate, wait) {
  await evaluate(`(()=>{const c=document.querySelector('.game-runtime-editor .engine-viewport-webgl');if(!c)throw Error('NO_WARMUP_CANVAS');
    const s={frames:0,firstTick:null,lastTick:Number(c.dataset.renderTick),startedAt:Date.now(),status:'COLLECTING'};
    const o=new MutationObserver(rows=>{for(const r of rows){const tick=Number(c.dataset.renderTick);if(r.attributeName!=='data-render-tick'||!Number.isSafeInteger(tick)||tick<=s.lastTick)continue;
      s.frames++;s.firstTick??=tick;s.lastTick=tick;if(s.frames===600){s.status='COMPLETE';s.endedAt=Date.now();o.disconnect();break;}}});
    o.observe(c,{attributes:true,attributeFilter:['data-render-tick']});window.__r18MemoryWarmup=s;return true;})()`);
  await wait("window.__r18MemoryWarmup.status==='COMPLETE'",180000);
  return evaluate('window.__r18MemoryWarmup');
}

export async function warmPlayer(client) {
  const result={frames:0,firstAttempt:null,lastAttempt:-1,startedAt:Date.now(),status:'COLLECTING'};
  const until=performance.now()+180000;
  while(result.frames<600 && performance.now()<until){
    const r=await client.readFrameUploads();assert.equal(r.status,'FRAME_UPLOADS_OBSERVED');
    const f=r.data;assert.equal(f.error,null);assert.equal(f.complete,true);assert.equal(f.droppedEvents,0);
    if(f.outcome==='PRESENTED_OR_OFFSCREEN_RENDERED'&&f.context.renderAttempt>result.lastAttempt){
      result.firstAttempt??=f.context.renderAttempt;result.lastAttempt=f.context.renderAttempt;result.frames++;
    }
    if(result.frames<600)await delay(16);
  }
  assert.equal(result.frames,600,'FIXED_WARMUP_TIMEOUT');result.endedAt=Date.now();result.status='COMPLETE';return result;
}
