// Private observation of actual build delivery; preserve the original Promise.
// oxlint-disable-next-line typescript/no-require-imports -- Electron sandbox preload loader.
const {contextBridge,ipcRenderer}=require('electron');
const ordinary=ipcRenderer.invoke.bind(ipcRenderer);
const listeners=new Set();let sequence=0,last=null,observerError=null;
const publish=(kind,value)=>{
 try{ipcRenderer.send('r17-build-observer:delivery',{kind,...value});}
 catch(error){observerError=String(error);}
};
const notify=receipt=>{for(const listener of listeners){try{listener(receipt);}catch(error){observerError=String(error);}}};
ipcRenderer.invoke=function(channel,...args){
 if(channel!=='studio:game-build:run')return ordinary(channel,...args);
 const id=++sequence,startedMs=performance.now(),timeOrigin=performance.timeOrigin;
 publish('start',{sequence:id,channel,args,startedMs,timeOrigin});
 const promise=ordinary(channel,...args);
 promise.then(reply=>{
  const receivedMs=performance.now();
  try{
   const replyJson=JSON.stringify(reply);
   last={sequence:id,channel,args,startedMs,receivedMs,timeOrigin,ok:reply.ok,replyJson};
   publish('end',last);notify(last);
  }catch(error){observerError=String(error);publish('observer-error',{sequence:id,error:observerError});}
 },error=>{
  last={sequence:id,channel,args,startedMs,receivedMs:performance.now(),timeOrigin,error:String(error)};
  publish('error',last);notify(last);
 });
 return promise;
};
contextBridge.exposeInMainWorld('r17BuildDeliveryObserver',Object.freeze({
 snapshot:()=>({sequence,last,observerError}),
 onReceipt:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},
}));
publish('ready',{timeOrigin:performance.timeOrigin,sandboxed:process.sandboxed,contextIsolated:process.contextIsolated});
