import assert from 'node:assert/strict';
import {instrumentReceiverScopes} from './receiver-native-scopes.mjs';
export {createReceiverScopes} from './receiver-native-scopes.mjs';
export function instrumentPatchScopes(file,source){
 if(file!=='native-render-bridge.ts')return instrumentReceiverScopes(file,source);
 let code=source;const edits=[];
 const run=(name,expression)=>`((globalThis as any).__n08ReceiverScopes?.run ?? ((_name:string,fn:()=>any)=>fn()))('${name}',()=>${expression})`;
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 const newline=source.includes('\r\n')?'\r\n':'\n';
 const before='const changed = new Map<string, T>();'+newline+'    for (const item of patch.changed) changed.set(item.id, own(item));';
 // Keep Map construction and eager changed-entry ownership in their original order.
 replace(before,'const changed = '+run('patch.changedOwn','{'+before+' return changed;}')+';');
 replace('return Object.freeze(before.map(item => changed.get(item.id) ?? item));',
  'const mapped = '+run('patch.stableMap','before.map(item => changed.get(item.id) ?? item)')+';\n    return '+run('patch.freezeArray','Object.freeze(mapped)')+';');
 replace('ownNativeControllerRender(patch.controller)',run('patch.controller','ownNativeControllerRender(patch.controller)'));
 for(const key of ['cameras','drawables','lights','resources']){
  const expression=`apply(old?.${key} ?? [], patch.${key}, own)`;
  replace(expression,run('patch.'+key,expression));
 }
 return{code,edits};
}
