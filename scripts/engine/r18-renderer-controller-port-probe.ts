import {subscribeWorkbenchRuntimePort} from '../../studio/electron/renderer/runtime-publication-port.ts';
import {RuntimePublicationEncoder} from '../../studio/workspace/native-runtime-publication.ts';
import {packRuntimeControllerPublication} from '../../studio/workspace/native-runtime-controller-transport.ts';
import type {RuntimePublicationDelivery} from '../../studio/workspace/native-runtime-controller-transport.ts';
import type {RuntimeRenderSnapshot} from '../../studio/contracts/runtime-session-protocol.ts';
import type {RuntimeSessionSummary} from '../../studio/workspace/workspace-types.ts';

const check:(ok:unknown,why:string)=>asserts ok=(ok,why)=>{if(!ok)throw Error(why);};
function equal(a:unknown,b:unknown):number{
  if(typeof a==='number'){check(Object.is(a,b),'NUMBER_CHANGED');return 1;}
  if(a&&typeof a==='object'){
    check(b&&typeof b==='object','OBJECT_CHANGED');const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();check(JSON.stringify(ak)===JSON.stringify(bk),'FIELDS_CHANGED');
    return ak.reduce((n,k)=>n+equal((a as Record<string,unknown>)[k],(b as Record<string,unknown>)[k]),0);
  }check(a===b,'VALUE_CHANGED');return 0;
}
Object.assign(window,{runOwnership:async(frames:RuntimeRenderSnapshot[])=>{
  let sender:MessagePort|undefined,serial=0,pendingRefresh=0,closed=0,published=0,accepted:RuntimeSessionSummary|undefined,error:string|undefined;
  const acknowledgements=new Map<number,()=>void>();let ready!:()=>void;const readiness=new Promise<void>(r=>ready=r);
  const rows:Record<string,unknown>[]=[];let copiedBytes=0,consumedBuffers=0,measuring=false;
  // The saved intrinsic is invoked with Reflect.apply and the original receiver.
  // eslint-disable-next-line typescript/unbound-method
  const originalSet=Uint8Array.prototype.set,originalClone=globalThis.structuredClone;
  Uint8Array.prototype.set=function(source:ArrayLike<number>,offset?:number){if(measuring)copiedBytes+=ArrayBuffer.isView(source)?source.byteLength:source.length;return Reflect.apply(originalSet,this,[source,offset]);};
  globalThis.structuredClone=<T>(value:T,options?:StructuredSerializeOptions):T=>{
    const before=measuring&&value instanceof ArrayBuffer&&options?.transfer?.includes(value)?value.byteLength:0;
    const result=originalClone(value,options);if(before&&value instanceof ArrayBuffer){check(value.byteLength===0,'RECEIVER_ALIAS_NOT_DETACHED');consumedBuffers++;}return result;
  };
  Object.assign(window,{aiGameStudio:{workspace:{
    openRuntimePublicationPort:async(id:string,root:string)=>{
      check(root==='private-ownership-probe','ROOT');const channel=new MessageChannel();sender=channel.port1;
      sender.onmessage=({data})=>{
        check(data.version==='runtime-publication-port/1','VERSION');
        if(data.kind==='refresh'){check(!pendingRefresh,'PARALLEL_REFRESH');pendingRefresh=data.request;ready();}
        else if(data.kind==='ack'){const done=acknowledgements.get(data.serial);check(done,'UNKNOWN_ACK');acknowledgements.delete(data.serial);done!();}
        else throw Error('UNEXPECTED_PORT_MESSAGE');
      };
      window.postMessage({version:'runtime-publication-port/1',kind:'ready',id},'*',[channel.port2]);return{ok:true};
    },
    closeRuntimePublicationPort:async()=>{closed++;return{ok:true};},
  }}});
  const off=subscribeWorkbenchRuntimePort('private-ownership-probe',value=>{accepted=value;published++;},message=>{error=message;});
  const post=async(delivery:RuntimePublicationDelivery)=>{
    const controller=delivery.version==='runtime-controller-publication/1'?delivery.controller:undefined;
    const bytes=controller?.values.byteLength??0,current=++serial;
    const ack=new Promise<void>(r=>acknowledgements.set(current,r));copiedBytes=0;consumedBuffers=0;measuring=true;
    sender!.postMessage({version:'runtime-publication-port/1',kind:'publication',serial:current,delivery},controller?[controller.values]:[]);
    if(bytes)check(controller!.values.byteLength===0,'SENDER_NOT_DETACHED');
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{await Promise.race([ack,new Promise((_r,j)=>timer=setTimeout(()=>j(Error('ACK_TIMEOUT')),5000))]);}finally{clearTimeout(timer);measuring=false;}
    check(!error,'PORT_ERROR:'+error);return{numericBytes:bytes,copiedBytes,consumedBuffers};
  };
  const finishRefresh=async()=>{check(pendingRefresh>0,'MISSING_REFRESH');sender!.postMessage({version:'runtime-publication-port/1',kind:'refreshed',request:pendingRefresh});pendingRefresh=0;await new Promise(r=>setTimeout(r,0));};
  const summary=(index:number,sequence:number,generation=1):RuntimeSessionSummary=>{const f={...originalClone(frames[index]!),sequence,generation};return{status:'running',sessionId:f.sessionId,executionRevision:f.payload.controller!.observation.revision,tick:f.tick,generation,sequence,seed:1501,durationMs:null,stateHash:null,renderSnapshot:f};};
  try{
    await readiness;const encoder=new RuntimePublicationEncoder('immutable-transport');let sequence=0;
    for(let i=0;i<frames.length;i++){
      const expected=summary(i,++sequence,i<3?1:2),wire=packRuntimeControllerPublication(encoder.encode(expected));
      const work=await post(wire);const numbers=equal(expected,accepted);check(work.copiedBytes===0&&work.consumedBuffers===1,'PRIVATE_COPY_WORK');
      rows.push({kind:'complete',index:i,numbers,...work});if(i===0)await finishRefresh();
    }
    for(const mutation of ['nan','tick','base']){
      const expected=summary(0,++sequence,3),e=new RuntimePublicationEncoder('immutable-transport');await post(packRuntimeControllerPublication(e.encode(expected)));
      const next=summary(1,++sequence,3),bad=originalClone(packRuntimeControllerPublication(e.encode(next)));
      check(bad.version==='runtime-controller-publication/1'&&bad.render.kind==='delta','MISSING_BAD_DELTA');
      if(mutation==='nan')new DataView(bad.controller.values).setFloat64(bad.controller.values.byteLength-8,NaN,true);
      else if(mutation==='tick')bad.runtime.tick++;else bad.render.baseSequence++;
      const old=accepted,count=published;await post(bad);check(accepted===old&&published===count,'BAD_VALUE_PUBLISHED');check(pendingRefresh>0,'BAD_VALUE_NOT_REFRESHED');
      const replacement=packRuntimeControllerPublication(new RuntimePublicationEncoder('immutable-transport').encode(next));const work=await post(replacement);equal(next,accepted);await finishRefresh();rows.push({kind:'rejected-and-refreshed',mutation,...work});
    }
    off();await new Promise(r=>setTimeout(r,0));check(closed===1&&!error,'PORT_RETIREMENT');
    return{status:'PASS',rows,published,closed,installedReceiver:true,actualBrowserMessagePort:true,contextBridgeBypass:true,qualification:'NOT_RUN'};
  }finally{off();sender?.close();Uint8Array.prototype.set=originalSet;globalThis.structuredClone=originalClone;}
}});
