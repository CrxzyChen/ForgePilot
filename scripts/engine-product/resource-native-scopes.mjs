import assert from 'node:assert/strict';
import {instrumentReceiverScopes} from './receiver-native-scopes.mjs';
export {createReceiverScopes} from './receiver-native-scopes.mjs';
export function instrumentResourceScopes(file,source){
 if(!['viewport-resource-targets.ts','viewport-content-source.ts'].includes(file))return instrumentReceiverScopes(file,source);
 let code=source;const edits=[];
 const wrap=(name,expression,count=1)=>{
  assert.equal(code.split(expression).length,count+1,expression);
  const after=`((globalThis as any).__n08ReceiverScopes?.run ?? ((_name:string,fn:()=>any)=>fn()))('${name}',()=>${expression})`;
  code=code.replaceAll(expression,after);edits.push({before:expression,after,count});
 };
 if(file==='viewport-resource-targets.ts'){
  wrap('targets.serializeObjects','JSON.stringify([...objects.values()])');
  wrap('targets.serializeAnimations','JSON.stringify([...animations.values()])');
  wrap('targets.serializeModels','JSON.stringify([...models.values()].sort((a, b) => a.resourceId.localeCompare(b.resourceId)))');
  wrap('targets.select','computeImmutableViewportResourceTargets(snapshot)',2);
 }else{
  wrap('content.classify','classifications(next)');
  wrap('content.images','selectViewportImages(next.payload.drawables, visible, projectRoot)');
  wrap('content.imageKey','JSON.stringify(images)');
  wrap('content.dependencies','samePayloadDependencies(previous.payload, next.payload)');
 }
 return{code,edits};
}
