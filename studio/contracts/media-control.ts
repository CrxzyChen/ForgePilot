/** Trusted Host capability only. Pixels and capture permission never enter project data. */
export type MediaRequest={version:'media-control/1';command:
  |{kind:'status'|'capabilities'|'inventory'|'pause'|'resume'|'stop'}
  |{kind:'camera';endpoint:string;width:number;height:number;fps:number}
  |{kind:'video';path:string}|{kind:'seek';frame:number}};
export type MediaState={version:'media-state/1';status:string;generation:number;frames:number;overwritten:number;active:boolean;error:string|null;
  gpu:{ready:false}|{ready:true;generation:number;sequence:number;uploads:number;draws:number;retired:number;live:boolean;deviceGeneration:number};
  endpoints?:{key:string;label:string}[];capabilities?:{camera:boolean;video:'AGMJPEG1';xr:'UNSUPPORTED';guest:false}};
const uint=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validMediaState(v:unknown):v is MediaState {
  if(!object(v)||Object.keys(v).some(k=>!['version','status','generation','frames','overwritten','active','error','gpu','endpoints','capabilities'].includes(k))||
    v.version!=='media-state/1'||!['idle','camera','video','playing','paused','switched','stopped','ended','failed','permission-expired','scene-exit','scene-replaced','dropped'].includes(String(v.status))||
    !uint(v.generation)||!uint(v.frames)||!uint(v.overwritten)||typeof v.active!=='boolean'||(v.error!==null&&(typeof v.error!=='string'||v.error.length>512))||!object(v.gpu))return false;
  const g=v.gpu;if(g.ready===false){if(Object.keys(g).join(',')!=='ready')return false;}
  else if(g.ready!==true||Object.keys(g).sort().join(',')!=='deviceGeneration,draws,generation,live,ready,retired,sequence,uploads'||typeof g.live!=='boolean'||!['deviceGeneration','draws','generation','retired','sequence','uploads'].every(k=>uint(g[k])))return false;
  if(v.endpoints!==undefined&&(!Array.isArray(v.endpoints)||v.endpoints.length>16||!v.endpoints.every(e=>object(e)&&Object.keys(e).sort().join(',')==='key,label'&&typeof e.key==='string'&&e.key.length>0&&e.key.length<=128&&typeof e.label==='string'&&e.label.length<=256)||new Set(v.endpoints.map(e=>e.key)).size!==v.endpoints.length))return false;
  if(v.capabilities!==undefined){const c=v.capabilities;if(!object(c)||Object.keys(c).sort().join(',')!=='camera,guest,video,xr'||typeof c.camera!=='boolean'||c.video!=='AGMJPEG1'||c.xr!=='UNSUPPORTED'||c.guest!==false)return false;}
  return true;
}
