import assert from 'node:assert/strict';
export function createReceiverScopes(now=()=>performance.now()){
 let active=false,rows=[],overflow=0,depth=0;
 return{
  begin(){if(active||depth)throw Error('RECEIVER_SCOPE_ACTIVE');active=true;rows=[];overflow=0;},
  run(name,fn){if(!active)return fn();const begin=now();depth++;let failed=false;try{return fn();}catch(e){failed=true;throw e;}finally{const end=now();depth--;if(rows.length<2048)rows.push({name,begin,end,failed});else overflow++;}},
  end(){if(!active||depth)throw Error('RECEIVER_SCOPE_STATE');active=false;return{identity:'n08-receiver-native-scopes/1',rows,overflow,retired:true};},
 };
}
export function instrumentReceiverScopes(file,source){
 const patches={
  'runtime-publication-port.ts':[
   ['listener!(layouts.expand(data.delivery,serial));',"const expanded=(globalThis as any).__n08ReceiverScopes.run('port.expand',()=>layouts.expand(data.delivery,serial));(globalThis as any).__n08ReceiverScopes.run('port.listener',()=>listener!(expanded));"],
   ['layouts.commit(receiving.delivery,receiving.serial,runtime)',"(globalThis as any).__n08ReceiverScopes.run('port.commit',()=>layouts.commit(receiving!.delivery,receiving!.serial,runtime))"],
   ['publish(runtime);',"(globalThis as any).__n08ReceiverScopes.run('port.publish',()=>publish(runtime));"],
  ],
  'runtime-publication-subscription.ts':[
   ['validateRuntimePublicationOrder(cursor, update.runtime)',"(globalThis as any).__n08ReceiverScopes.run('subscription.order',()=>validateRuntimePublicationOrder(cursor, update.runtime))"],
   ['applyRuntimePublication(previous, update, ownership)',"(globalThis as any).__n08ReceiverScopes.run('subscription.apply',()=>applyRuntimePublication(previous, update, ownership))"],
   ['ownRenderPayload(snapshot.payload)',"(globalThis as any).__n08ReceiverScopes.run('subscription.own',()=>ownRenderPayload(snapshot.payload))"],
  ],
  'native-runtime-publication.ts':[
   ['unpackRuntimeControllerPublication(delivery,ownership)',"(globalThis as any).__n08ReceiverScopes.run('apply.unpackController',()=>unpackRuntimeControllerPublication(delivery,ownership))"],
   ['validateDelta(update.render.patch, base.payload, ownership);',"(globalThis as any).__n08ReceiverScopes.run('apply.validateDelta',()=>validateDelta(update.render.patch, base.payload, ownership));"],
   ['applyNativeRenderPatchWithOwner(base.payload, update.render.patch, identity, ownPrivateRenderPatchValue)',"(globalThis as any).__n08ReceiverScopes.run('apply.patch',()=>applyNativeRenderPatchWithOwner(base.payload, update.render.patch, identity, ownPrivateRenderPatchValue))"],
  ],
 };
 let code=source;const edits=[];assert(patches[file]);
 for(const[before,template]of patches[file]){const after=template.replaceAll('(globalThis as any).__n08ReceiverScopes.run',"((globalThis as any).__n08ReceiverScopes?.run ?? ((_name:string,fn:()=>any)=>fn()))");assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
 return{code,edits};
}
