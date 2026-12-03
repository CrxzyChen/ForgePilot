// Diagnostic-only module: appended to the actual UI View module in a private build.
const owners=[],retired=[],seen=new WeakMap();let cycle=-1;
function track(value){
 let row=seen.get(value);
 if(!row){
  if(owners.length>=128)throw Error('UI_OWNER_OBSERVER_CAPACITY');
  row={id:owners.length+1,cycle,ref:new WeakRef(value)};owners.push(row);seen.set(value,row);
 }
 return row;
}
export function observeUiOwner(Class){
 const start=Class.prototype.start,dispose=Class.prototype.dispose;
 if(typeof start!=='function'||typeof dispose!=='function'||
    typeof Object.getOwnPropertyDescriptor(Class.prototype,'work')?.get!=='function'||
    typeof Object.getOwnPropertyDescriptor(Class.prototype,'capacity')?.get!=='function')throw Error('UI_OWNER_CONTRACT');
 Class.prototype.start=function(...args){track(this);return start.apply(this,args);};
 Class.prototype.dispose=function(...args){
  const row=track(this),result=dispose.apply(this,args);
  const record=status=>{
   if(retired.length>=256)throw Error('UI_OWNER_EVENT_CAPACITY');
   retired.push({id:row.id,cycle:row.cycle,status,work:this.work,capacity:this.capacity});
  };
  void result.then(()=>record('FULFILLED'),()=>record('REJECTED'));
  return result;
 };
}
window.r16UiOwnerCycle=value=>{
 if(!Number.isInteger(value)||value!==cycle+1)throw Error('UI_OWNER_CYCLE');cycle=value;
};
window.r16UiOwnerSnapshot=()=>({cycle,created:owners.length,
 owners:owners.flatMap(row=>{const value=row.ref.deref();return value?[{id:row.id,cycle:row.cycle,work:value.work,capacity:value.capacity}]:[];}),
 // Work consists of detached scalar counter records; no owner references escape.
 retired:structuredClone(retired),
});
