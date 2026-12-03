// Serialized into the private renderer. Observer state contains no strong DOM references.
export function installReviewWeakOwners() {
 if (window.r17ReviewWeakOwners) throw Error('Weak observer already installed');
 const rows=[];
 const capture=(cycle,phase)=>{
  if(!Number.isInteger(cycle)||cycle<0||cycle>=256||!['metadata','file'].includes(phase))throw Error('Invalid capture');
  if(rows.some(r=>r.cycle===cycle&&r.phase===phase))throw Error('Duplicate capture');
  const dialog=document.querySelector('.complete-change-review');
  const editors=[...document.querySelectorAll('.complete-change-review .monaco-editor.original-in-monaco-diff-editor, .complete-change-review .monaco-editor.modified-in-monaco-diff-editor')];
  if(editors.filter(n=>n.classList.contains('original-in-monaco-diff-editor')).length!==1||editors.filter(n=>n.classList.contains('modified-in-monaco-diff-editor')).length!==1)throw Error('Original/modified editor pair missing');
  if(!dialog?.isConnected||editors.length!==2||editors.some(n=>!n.isConnected))throw Error('Visible editor roots missing');
  if(phase==='metadata')rows.push({cycle,phase,kind:'dialog',weak:new WeakRef(dialog)});
  for(const node of editors)rows.push({cycle,phase,kind:phase+'-editor',weak:new WeakRef(node)});
  if(rows.length>1280)throw Error('Weak observer capacity');
  return{cycle,phase,dialogConnected:true,editorRoots:editors.length,totalWeakRefs:rows.length};
 };
 const snapshot=cycle=>{
  const groups={};
  for(const kind of ['dialog','metadata-editor','file-editor']){
   const selected=rows.filter(r=>r.kind===kind);let alive=0,connected=0,olderThan32Alive=0,oldestAliveCycle=null;
   for(const row of selected){const target=row.weak.deref();if(target){alive++;if(target.isConnected)connected++;if(row.cycle<=cycle-32)olderThan32Alive++;oldestAliveCycle??=row.cycle;}}
   groups[kind]={created:selected.length,alive,collected:selected.length-alive,connected,olderThan32Alive,oldestAliveCycle};
  }
  return{cycle,totalWeakRefs:rows.length,groups};
 };
 window.r17ReviewWeakOwners=Object.freeze({capture,snapshot});
 return snapshot(-1);
}
