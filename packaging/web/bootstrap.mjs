import {BrowserPlayer} from './player.mjs';
import {ContentPort} from './platform/content.mjs';
import {loadBrowserPackage} from './resources/browser.mjs';
const status=document.querySelector('#status'),canvas=document.querySelector('#game');
const fail=e=>{status.textContent=String(e);console.error(e)};
try {
  if(!isSecureContext)throw Error('WEB_SECURE_CONTEXT_REQUIRED');
  const content=await loadBrowserPackage(new ContentPort(new URL('.',location.href)));
  const player=new BrowserPlayer(canvas);globalThis.gamePlayer=player;
  await player.open(content.package,content.wasm);status.textContent='已就绪，方向键移动';
  for(const [button,op]of [['pause','pause'],['resume','resume'],['save','save'],['load','load']])document.querySelector('#'+button).onclick=()=>player.request({op,slot:'default'}).then(()=>status.textContent='已提交').catch(fail);
  document.querySelector('#start').onclick=e=>player.unlock(e).then(()=>{canvas.focus();status.textContent='已开启声音设备'}).catch(fail);
  document.querySelector('#close').onclick=()=>player.close().then(()=>status.textContent='已退出').catch(fail);
  if('serviceWorker'in navigator){await navigator.serviceWorker.register('./service-worker.mjs',{type:'module'});await navigator.serviceWorker.ready;}
}catch(e){fail(e)}
