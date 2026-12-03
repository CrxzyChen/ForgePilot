// Private measurement preload; the production bridge and promise are unchanged.
// oxlint-disable-next-line typescript/no-require-imports -- Electron's sandboxed preload uses its limited CommonJS loader.
const {contextBridge,ipcRenderer}=require('electron');
const ordinary=ipcRenderer.invoke.bind(ipcRenderer);
const listeners=new Set();let sequence=0,last=null,observerError=null;
const publish=(kind,value)=>ipcRenderer.send('r17-authoring-observer:delivery',{kind,...value});
ipcRenderer.invoke=function(channel,...args){
 if(channel!=='studio:workspace:execute'||args[0]!=='history.undo')return ordinary(channel,...args);
 const id=++sequence,startedMs=performance.now(),timeOrigin=performance.timeOrigin;
 publish('start',{sequence:id,channel,args,startedMs,timeOrigin});
 const promise=ordinary(channel,...args);
 promise.then(reply=>{
  const receivedMs=performance.now();
  try{
   const receipt={sequence:id,channel,args,startedMs,receivedMs,timeOrigin,ok:reply.ok,changed:reply.value?.changed??null,message:reply.value?.message??null,command:reply.value?.command??null};
   publish('end',{...receipt,replyJson:JSON.stringify(reply)});
   last=receipt;for(const listener of listeners)listener(receipt);
  }catch(error){observerError=String(error);publish('observer-error',{sequence:id,error:observerError});}
 },error=>{
  last={sequence:id,channel,args,startedMs,receivedMs:performance.now(),timeOrigin,error:String(error)};
  publish('error',last);for(const listener of listeners)listener(last);
 });
 return promise;
};
contextBridge.exposeInMainWorld('r17AuthoringDeliveryObserver',Object.freeze({
 snapshot:()=>({sequence,last,observerError}),
 onReceipt:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},
}));
publish('ready',{timeOrigin:performance.timeOrigin,sandboxed:process.sandboxed,contextIsolated:process.contextIsolated});
