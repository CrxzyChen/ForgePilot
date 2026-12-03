/** Engine internal window-control/1; not a Game SDK widget or device qualification. */
import {validDeviceResult, type DeviceCommand, type DeviceResult} from './device-input.ts';
export type WindowCommand =
  | DeviceCommand
  | {kind:'accessibility-language';language:string}
  | {kind:'list'|'state'|'close'|'text-blur'|'copy'|'cut'|'paste'}
  | {kind:'text-focus';rect:[number,number,number,number]}
  | {kind:'text';phase:'enabled'|'disabled'|'preedit'|'commit';text:string;range:[number,number]|null}
  | {kind:'select';start:number;end:number}
  | {kind:'capture';mode:'release'|'confined'|'locked'}
  | {kind:'lifecycle';event:'background'|'foreground'|'suspend'|'resume'}
  | {kind:'resize';size:[number,number]};
export type WindowRequest={version:'window-control/1';window:number;command:WindowCommand};
export type WindowState={version:'window-state/1';display:{id:number;monitor:number|null;size:[number,number];scale:number;generation:number};view:string;tick:number;session:string;paused:boolean;closed:boolean;closing:boolean;worker:boolean;renderer:boolean;text:null|{text:string;preedit:string;focused:boolean;captured:boolean;candidate:number[]};[key:string]:unknown};
export type WindowResult=WindowState|{windows:WindowState[]}|DeviceResult;
export function validWindowResult(value:unknown):value is WindowResult {
 if(!value || typeof value!=='object' || Array.isArray(value))return false;
 const r=value as Record<string,unknown>;
 if('windows' in r)return Array.isArray(r.windows) && r.windows.length<=8 && r.windows.every(v=>validWindowResult(v)&&'version' in v&&v.version==='window-state/1');
 if(validDeviceResult(r))return true;
 const d=r.display as WindowState['display'];
 return r.version==='window-state/1' && typeof r.view==='string' && typeof r.session==='string' && Number.isSafeInteger(r.tick) && Number(r.tick)>=0 &&
 ['paused','closed','closing','worker','renderer'].every(k=>typeof r[k]==='boolean') && !!d && Number.isSafeInteger(d.id) && d.id>0 && Number.isSafeInteger(d.generation) && d.generation>0 &&
 Number.isFinite(d.scale) && d.scale>0 && Array.isArray(d.size) && d.size.length===2 && d.size.every(v=>Number.isInteger(v)&&v>=0);
}
