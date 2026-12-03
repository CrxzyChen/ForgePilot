import { NativeUiPresentationResourcesV2 } from '../../studio/electron/renderer/native-ui-resources-v2.ts';
import { NativeUiViewV2 } from '../../studio/electron/renderer/native-ui-view-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';

const check = (ok, message) => { if (!ok) throw Error(message); };
const latch = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return {promise, release}; };
const outcome = promise => promise.then(() => 'READY', error => error.message);
window.runCleanup = async (kind, fixture) => {
  const summary = {version:'native-ui-view/2',token:fixture.publication.token,
    source:{source:'ui/main.json',sha256:fixture.publication.documentSha256,bytes:1},
    nodes:fixture.publication.updates.map(({id,kind,text_style,image})=>({id,kind,text_style,image})),
    font:NATIVE_UI_FONT_V2,images:[fixture.image],observeWork:false};
  const buffers=[], bitmaps=[], owners=[], pending=[], closing=[];
  const gate=latch(); let entered=latch(), held=false, enteredCount=0, imageReads=0, subscriptions=0, nativeCloses=0;
  const stage=kind==='view-replacement'?'decode':kind.split('-')[0];
  const rejection=kind.endsWith('-rejection');
  const originalBitmap=window.createImageBitmap, originalDigest=crypto.subtle.digest.bind(crypto.subtle);
  const pause=async () => {enteredCount++;entered.release();await gate.promise;if(rejection)throw Error('CONTROLLED_'+stage.toUpperCase()+'_FAILURE');};
  const read=async id => {
    const font=id===summary.font.id;
    const bytes=new Uint8Array(await (await fetch(font?'./font.ttf':'./image.png')).arrayBuffer());
    buffers.push(bytes.buffer);
    if(!font){imageReads++;if(held&&stage==='read') {
      try {await pause();} catch(error) {bytes.buffer.transfer(0);throw error;}
    }}
    return {token:summary.token,kind:font?'font':'image',mime:font?'font/ttf':'image/png',metadata:font?summary.font:fixture.image,bytes};
  };
  const verify=async () => ({version:'native-ui-font-verification/1',token:summary.token,kind:'font',mime:'font/ttf',metadata:summary.font});
  crypto.subtle.digest=async (...args) => {if(held&&stage==='hash'&&args[1].byteLength===fixture.image.encodedBytes)await pause();return originalDigest(...args);};
  window.createImageBitmap=async (...args) => {
    if(held&&stage==='decode')await pause();
    const bitmap=await originalBitmap(...args);bitmaps.push(bitmap);return bitmap;
  };
  const make=() => {
    if(kind==='view-replacement') {
      const root=document.createElement('div');document.body.append(root);
      const api={async nativeUiResource(_root,_token,id){return {ok:true,value:await read(id)};},
        async nativeUiFontVerification(){return {ok:true,value:await verify()};},
        async subscribeNativeUi(){subscriptions++;return ()=>{};},
        async nativeUi(_root,name){if(name==='runtime.ui.close')nativeCloses++;return {ok:true,value:{}};}};
      const owner=new NativeUiViewV2(root,'cold-load-fixture',summary,{deliver(){},resetGameInput(){},failed(error){throw error;}},api);
      owners.push(owner);return {owner,start:()=>owner.start(),dispose:()=>{const p=owner.dispose();closing.push(p);return p;},capacity:()=>owner.capacity.coldLoad};
    }
    const owner=new NativeUiPresentationResourcesV2(summary,read,'transferred',verify);
    owners.push(owner);return {owner,start:()=>owner.load(),dispose:()=>owner.dispose(),capacity:()=>owner.coldLoadCapacity};
  };
  try {
    // Warm the one immutable font with the actual engine font bytes. This does
    // not bypass any later per-view font verification or image validation.
    const warm=new NativeUiPresentationResourcesV2(summary,read,'transferred',verify);
    await warm.load();warm.dispose();
    if(kind==='ready-view-coexistence') {
      const views=[];
      for(let i=0;i<3;i++){const v=make();await v.start();views.push(v);}
      check(views.every(v=>v.owner.work.ready),'Ready owners must coexist');
      check(await outcome(views[0].start())==='NATIVE_UI_RESOURCE_STATE','Repeated start error changed');
      const capacity=views[0].capacity();check(capacity?.current.loads===0,'Ready owners retain cold slots');
      capacity.current.loads=99;capacity.limits.loads=99;capacity.peaks.loads=99;
      check(views[0].capacity().current.loads===0&&views[0].capacity().limits.loads===2&&views[0].capacity().peaks.loads===1,'Capacity report is not detached');
      for(const v of views)await v.dispose();
      check(await outcome(views[0].start())==='NATIVE_UI_VIEW_CLOSED','Closed start error changed');
      check(buffers.every(b=>b.byteLength===0)&&bitmaps.every(b=>b.width===0),'Ready cleanup retained buffers or bitmaps');
      return {kind,status:'PASS',checks:['three ready owners','repeat/closed errors','detached capacity report','terminal retirement'],capacity:views[0].capacity()};
    }
    held=true;imageReads=0;
    const views=[];
    for(let i=0;i<8;i++) {
      entered=latch();const v=make();views.push(v);
      const result=outcome(v.start());pending.push(result);
      await Promise.race([entered.promise,result]);
      if(!rejection)void v.dispose();
    }
    const heldCount=enteredCount, heldReads=imageReads, heldCapacity=views[0].capacity();
    gate.release();const results=await Promise.all(pending);await Promise.all(closing);
    // Check the observable capacity breach before the newly added getter, so
    // the baseline records real eight-operation accumulation, not missing API.
    check(heldCount===2,`UNBOUNDED_COLD_LOADS: expected 2, observed ${heldCount}; imageReads=${heldReads}`);
    check(heldReads===2,'Busy admission invoked resource IO');
    check(heldCapacity?.version==='native-ui-cold-load-capacity/1'&&heldCapacity.current.loads===2&&heldCapacity.peaks.loads===2,'Disposal released an unsettled slot');
    check(results.slice(0,2).every(r=>r===(rejection?'CONTROLLED_'+stage.toUpperCase()+'_FAILURE':'NATIVE_UI_VIEW_CLOSED')),'Original failure/closed error lost: '+JSON.stringify(results));
    check(results.slice(2).every(r=>r==='NATIVE_UI_RESOURCE_BUSY'),'Overload did not fail closed');
    check(views[0].capacity().current.loads===0,'Settled slots leaked');
    check(buffers.every(b=>b.byteLength===0)&&bitmaps.every(b=>b.width===0),'Late buffers or bitmaps retained');
    if(kind==='view-replacement')check(subscriptions===0&&nativeCloses===8,'Retired initialization subscribed or failed to close native owner');
    held=false;
    const recovered=new NativeUiPresentationResourcesV2(summary,read,'transferred',verify);await recovered.load();
    check(recovered.work.ready&&recovered.coldLoadCapacity.current.loads===0,'Capacity did not recover');recovered.dispose();
    return {kind,status:'PASS',checks:['eight starts / two admissions','six pre-IO BUSY refusals','retirement retains slot','original terminal errors','late resource retirement','successful recovery'],heldCount,heldReads,results,heldCapacity,capacity:views[0].capacity(),nativeCloses,subscriptions};
  } finally {
    gate.release();await Promise.all(pending);for(const owner of owners)await owner.dispose();await Promise.all(closing);
    window.createImageBitmap=originalBitmap;crypto.subtle.digest=originalDigest;
  }
};
