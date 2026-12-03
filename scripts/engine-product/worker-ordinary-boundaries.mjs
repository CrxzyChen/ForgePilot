/** Ordinary React ownership transitions, with only device-loss injection private to the test Worker. */
export function installWorkerOrdinaryBoundaries(h){
 const check=(v,m)=>{if(!v)throw Error('ORDINARY_WORKER:'+m);};
 const wait=async(fn)=>{for(let i=0;i<1200;i++){if(fn())return;await h.next();}throw Error('ORDINARY_WORKER:boundary timeout');};
 const epoch=()=>h.metrics().workerPicture?.epoch;
 const ends=()=>window.workerLifetimes.filter(r=>r.phase==='retired');
 const retired=async(old)=>{await wait(()=>ends().some(r=>r.epoch===old));const end=ends().find(r=>r.epoch===old);check(!end.forced&&end.reply.owned===0&&end.reply.resources.bytes===0&&end.reply.images.bytes===0,'retirement');};
 window.workerBoundaryChecks=async()=>{
  const rows=[],original=h.getSnapshot();let old=epoch();check(old,'initial owner');
  await window.resize(640,360);check(epoch()===old,'resize replaced resource owner');await window.resize(1280,720);check(epoch()===old,'resize return replaced owner');rows.push({name:'resize',epoch:old});
  document.querySelector('#root').style.visibility='hidden';await retired(old);
  document.querySelector('#root').style.visibility='visible';await h.ready();check(epoch()!==old,'visibility did not recreate owner');rows.push({name:'hide-show',before:old,after:epoch()});
  old=epoch();h.setSources({'unused-lifecycle-resource-key':'source-version-2'});h.render();await retired(old);await h.ready();check(epoch()!==old,'source version did not recreate owner');rows.push({name:'source-version',before:old,after:epoch()});
  old=epoch();h.setSnapshot({...original,generation:original.generation+1});h.render();await retired(old);await h.ready();check(epoch()!==old,'generation did not recreate owner');rows.push({name:'generation',before:old,after:epoch()});
  old=epoch();const worker=window.__n08TestRenderWorkers.at(-1);check(worker,'device owner');worker.postMessage({kind:'test-lose-context'});
  await wait(()=>document.querySelector('.engine-model-resource-status')?.textContent.includes('CONTEXT_LOST'));await retired(old);
  const button=document.querySelector('.engine-model-resource-status button');check(button,'ordinary retry control');button.click();await h.ready();check(epoch()!==old,'retry reused failed owner');rows.push({name:'device-loss-and-ui-retry',before:old,after:epoch()});
  old=epoch();h.unmount();await retired(old);h.render();await h.ready();check(epoch()!==old,'remount reused owner');rows.push({name:'unmount-remount',before:old,after:epoch()});
  check(ends().every(r=>!r.forced&&r.reply.owned===0&&r.reply.resources.bytes===0&&r.reply.images.bytes===0),'retired ownership');
  return{rows,live:epoch(),scope:'Real viewport resize/visibility/source-version/generation/device-loss+UIretry/remount; no project switch, native stop/resume or performance claim.'};
 };
}
