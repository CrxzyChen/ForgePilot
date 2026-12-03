import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createNativePhysicsSave,readNativePhysicsSave} from './native-physics-save.ts';
void test('physical save transfers preserve explicit versions and reject invalid region dependencies',()=>{
  for(const transfer of [{version:'native-physics-transfer/1',base64:'e30='},{version:'native-physics-transfer/2',base64:'e30=',regions:[{id:'region:a',base64:'e30='}]}]) {
    const envelope=createNativePhysicsSave(transfer,'revision','scene');assert.deepEqual(readNativePhysicsSave(envelope,'revision','scene'),transfer);
    assert.throws(()=>readNativePhysicsSave(envelope,'other','scene'),/source or scene differs/);
  }
  for(const transfer of [{version:'native-physics-transfer/2',base64:'e30='},
    {version:'native-physics-transfer/2',base64:'e30=',regions:[]},
    {version:'native-physics-transfer/1',base64:'e30=',regions:[]},
    {version:'native-physics-transfer/2',base64:'e30=',regions:[{id:'region:a',base64:'not canonical'}]},
    {version:'native-physics-transfer/2',base64:'e30=',regions:[{id:'region:a',base64:'e30='},{id:'region:a',base64:'e30='}]}])
    assert.throws(()=>createNativePhysicsSave(transfer,'revision','scene'),/Invalid physical checkpoint/);
});
