import {ProjectError} from '../contracts/project.ts';
const buttons=new Set(['South','East','West','North','LeftShoulder','RightShoulder','LeftStick','RightStick','Start','Select','Up','Down','Left','Right'].map(s=>'Gamepad'+s));
const axes=new Set(['LeftX','LeftY','RightX','RightY','LeftTrigger','RightTrigger'].map(s=>'Gamepad'+s));
const speechAxes = new Set(['SpeechOutputLevel', 'SpeechOutputViseme']);
const touchAxes = new Set(['TouchTapX', 'TouchTapY', 'TouchPointX', 'TouchPointY', 'TouchStickX', 'TouchStickY', 'TouchLookX', 'TouchLookY']);
const gestures = new Set(['TouchTap', 'TouchPointDown', 'TouchPointCancel', 'TouchSwipeLeft', 'TouchSwipeRight', 'TouchStickZone']);
/** Device-input/1 admission. Existing keyboard spelling/order is unchanged. */
export function validateDeviceBindings(actions:readonly {id:string;bindings:string[]}[],declarations:readonly Record<string,string>[]) {
 for(const a of actions)for(const binding of a.bindings){
  if(!binding.startsWith('Gamepad')&&!speechAxes.has(binding)&&binding!=='TouchContact'&&!touchAxes.has(binding)&&!gestures.has(binding))continue;
  const kinds=declarations.map(d=>d[a.id]);
  const numericAxis = speechAxes.has(binding) || axes.has(binding) || touchAxes.has(binding);
  if((numericAxis&&!kinds.includes('number')) || (!numericAxis&&!buttons.has(binding)&&binding!=='TouchContact'&&!gestures.has(binding)) || !kinds.some(k=>k==='number'||k==='boolean'))
   throw new ProjectError('NATIVE_DEVICE_BINDING','Device binding must use a declared scalar action; axes require number.');
 }
}
