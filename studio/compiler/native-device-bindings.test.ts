import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateDeviceBindings as validate} from './native-device-bindings.ts';
await test('local speech output binds only to a declared numeric input', () => {
 const action = [{id:'input:speech', bindings:['SpeechOutputLevel']}];
 validate(action, [{'input:speech':'number'}]);
 for (const type of ['boolean','vec2']) {
  assert.throws(() => validate(action, [{'input:speech':type}]), {code:'NATIVE_DEVICE_BINDING'});
 }
});
await test('device bindings admit scalar buttons/touch and numeric axes without changing keyboard order',()=>{
 const actions=[{id:'move',bindings:['KeyW','GamepadLeftX','TouchContact']},{id:'confirm',bindings:['GamepadSouth','Space']}];
 const before=JSON.stringify(actions);validate(actions,[{move:'number',confirm:'boolean'}]);assert.equal(JSON.stringify(actions),before);
 validate([{id:'move',bindings:['GamepadLeftX']}],[{move:'boolean'},{move:'number'}]);
});
await test('unknown gamepad names, axes bound only to boolean and non-scalar touch fail admission',()=>{
 for(const [binding,kind] of [['GamepadUnknown','number'],['GamepadLeftX','boolean'],['TouchContact','vec2']])assert.throws(()=>validate([{id:'a',bindings:[binding!]}],[{a:kind!}]),{code:'NATIVE_DEVICE_BINDING'});
});
await test('surface taps require numeric coordinates and accept scalar commit and swipe bindings', () => {
 for (const binding of ['TouchTapX', 'TouchTapY', 'TouchPointX', 'TouchPointY']) {
  validate([{id:'axis', bindings:[binding]}], [{axis:'number'}]);
  assert.throws(() => validate([{id:'axis',bindings:[binding]}],[{axis:'boolean'}]),{code:'NATIVE_DEVICE_BINDING'});
 }
 for (const binding of ['TouchTap', 'TouchSwipeLeft', 'TouchSwipeRight', 'TouchPointDown', 'TouchPointCancel']) {
  validate([{id:'go', bindings:[binding]}], [{go:'boolean'}]);
  assert.throws(() => validate([{id:'go',bindings:[binding]}],[{go:'vec2'}]),{code:'NATIVE_DEVICE_BINDING'});
 }
});
await test('virtual stick and camera axes need numeric actions and the authored zone needs a scalar action', () => {
 for (const binding of ['TouchStickX','TouchStickY','TouchLookX','TouchLookY']) {
  validate([{id:'axis',bindings:[binding]}],[{axis:'number'}]);
  assert.throws(()=>validate([{id:'axis',bindings:[binding]}],[{axis:'boolean'}]),{code:'NATIVE_DEVICE_BINDING'});
 }
 validate([{id:'pad',bindings:['TouchStickZone']}],[{pad:'boolean'}]);
 assert.throws(()=>validate([{id:'pad',bindings:['TouchStickZone']}],[{pad:'vec2'}]),{code:'NATIVE_DEVICE_BINDING'});
});
