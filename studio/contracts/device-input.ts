import {utf8ByteLength} from './utf8.ts';
/** Internal device-input/1. Native handles and gameplay policy stay out of IPC. */
export type InputDevice = {id:number;generation:number};
export type PadButton = 'South'|'East'|'West'|'North'|'LeftShoulder'|'RightShoulder'|'LeftStick'|'RightStick'|'Start'|'Select'|'Up'|'Down'|'Left'|'Right';
export type PadAxis = 'LeftX'|'LeftY'|'RightX'|'RightY'|'LeftTrigger'|'RightTrigger';
export type PadEvent = {kind:'Connected'|'Removed';device:InputDevice} |
 {kind:'Button';device:InputDevice;button:PadButton;pressed:boolean} |
 {kind:'Axis';device:InputDevice;axis:PadAxis;value:number};
export type TouchEvent = {device:InputDevice;contact:number;phase:'Start'|'Move'|'End'|'Cancel';position:[number,number]};
export type SemanticTape = {version:'semantic-input/1';mappingRevision:number;mappingIdentity:string;entries:{tick:number;action:string;value:number}[];truncated:boolean};
export type DeviceCommand =
 | {kind:'input-devices'|'input-record-start'|'input-record-stop'}
 | {kind:'input-rumble';request:{device:InputDevice;low:number;high:number;milliseconds:number}}
 | {kind:'input-rebind';revision:number;bindings:[string,string[]][]}
 | {kind:'input-replay';tape:SemanticTape}
 | {kind:'input-inject-pad';event:PadEvent}
 | {kind:'input-inject-touch';event:TouchEvent}
 | {kind:'virtual-keyboard';visible:boolean};
export type DeviceSnapshot = {version:'device-input/1';backend:'xinput'|'unsupported';devices:InputDevice[];activeRumbles:number;polls:number;stopErrors:number;physicalQualification:'NOT_RUN'};
export type DeviceResult = DeviceSnapshot | {version:'device-output/1';accepted:true} | {tape:SemanticTape};
const obj=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v);
const uint=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const exact=(v:Record<string,unknown>,keys:string)=>Object.keys(v).sort().join(',')===keys;
export function validSemanticTape(v:unknown):v is SemanticTape {
 if(!obj(v)||!exact(v,'entries,mappingIdentity,mappingRevision,truncated,version'))return false;
 return v.version==='semantic-input/1' && uint(v.mappingRevision) && v.mappingRevision>0 &&
  typeof v.mappingIdentity==='string' && /^[a-f0-9]{64}$/u.test(v.mappingIdentity) && typeof v.truncated==='boolean' &&
  Array.isArray(v.entries) && v.entries.length<=256 && v.entries.every(e=>obj(e)&&exact(e,'action,tick,value')&&uint(e.tick)&&
   typeof e.action==='string'&&utf8ByteLength(e.action)<=240&&typeof e.value==='number'&&Number.isFinite(e.value)) &&
  utf8ByteLength(JSON.stringify(v))<=2048;
}
export function validDeviceResult(v:unknown):v is DeviceResult {
 if(!obj(v))return false;
 if('tape' in v)return exact(v,'tape')&&validSemanticTape(v.tape);
 if(v.version==='device-output/1')return exact(v,'accepted,version')&&v.accepted===true;
 return exact(v,'activeRumbles,backend,devices,physicalQualification,polls,stopErrors,version') && v.version==='device-input/1' &&
  (v.backend==='xinput'||v.backend==='unsupported') && v.physicalQualification==='NOT_RUN' &&
  uint(v.polls)&&uint(v.stopErrors)&&uint(v.activeRumbles)&&v.activeRumbles<=4 &&
  Array.isArray(v.devices)&&v.devices.length<=4&&v.devices.every(d=>obj(d)&&exact(d,'generation,id')&&uint(d.id)&&d.id>=1&&d.id<=4&&uint(d.generation)&&d.generation>0)&&
  new Set(v.devices.map(d=>d.id)).size===v.devices.length;
}
