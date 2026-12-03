import {createViewportWorkerServer} from './viewport-worker-server.ts';
import type {ViewportWorkerCommand,ViewportWorkerReply} from './viewport-worker-protocol.ts';
// Keep this entry independent of window, React and native-process ownership.
const scope=globalThis as unknown as {
  requestAnimationFrame(callback:()=>void):number;cancelAnimationFrame(handle:number):void;
  setTimeout(callback:()=>void,delay:number):number;clearTimeout(handle:number):void;
  postMessage(value:ViewportWorkerReply,transfer?:Transferable[]):void;
  onmessage:((event:MessageEvent<ViewportWorkerCommand>)=>void)|null;
};
const server=createViewportWorkerServer({clock:{frame:f=>scope.requestAnimationFrame(f),cancelFrame:h=>scope.cancelAnimationFrame(h),
  task:(f,d)=>scope.setTimeout(f,d),cancelTask:h=>scope.clearTimeout(h)},send:(reply,transfer)=>scope.postMessage(reply,transfer)});
scope.onmessage=event=>server.receive(event.data);
