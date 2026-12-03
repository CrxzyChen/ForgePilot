/** Trusted native Host control only; never a guest SDK or content permission. */
export type AudioInputRequest = {version:'audio-input-control/1';command:
  |{kind:'inventory'|'status'|'finish'|'cancel'}|{kind:'start';endpoint:string}};
export type AudioInputState = {version:'audio-input-state/1';generation:number;active:boolean;frames:number;
  channels:number;sampleRate:number;status:'idle'|'recording'|'finished'|'cancelled'|'switched'|'failed'|'scene-exit'|'scene-replaced';
  error:string|null;retirements:number;endpoints?:{key:string;label:string;default:boolean;available:boolean}[]};
const uint=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
export function validAudioInputState(v:unknown):v is AudioInputState {
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  const r=v as AudioInputState;
  if(Object.keys(r).some(k=>!['version','generation','active','frames','channels','sampleRate','status','error','retirements','endpoints'].includes(k))||
    r.version!=='audio-input-state/1'||!uint(r.generation)||typeof r.active!=='boolean'||!uint(r.frames)||!uint(r.channels)||r.channels>8||
    !uint(r.sampleRate)||(r.sampleRate!==0&&(r.sampleRate<8000||r.sampleRate>192000))||!uint(r.retirements)||
    !['idle','recording','finished','cancelled','switched','failed','scene-exit','scene-replaced'].includes(r.status)||
    (r.error!==null&&(typeof r.error!=='string'||r.error.length>512))||r.frames>r.sampleRate*10||
    (r.active&&(r.channels<1||r.sampleRate===0||r.generation===0)))return false;
  return r.endpoints===undefined||(Array.isArray(r.endpoints)&&r.endpoints.length<=64&&r.endpoints.every(e=>e&&typeof e==='object'&&
    Object.keys(e).sort().join(',')==='available,default,key,label'&&typeof e.key==='string'&&e.key.length>0&&e.key.length<=128&&
    typeof e.label==='string'&&e.label.length<=256&&typeof e.default==='boolean'&&typeof e.available==='boolean')&&new Set(r.endpoints.map(e=>e.key)).size===r.endpoints.length);
}
