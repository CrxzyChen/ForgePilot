import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import {EventEmitter} from 'node:events';
import {syncBuiltinESMExports} from 'node:module';
import {prepareNativeTextures} from '../../studio/workspace/native-texture-preparation.ts';

// Exercise receipt admission without allocating the advertised disk payload.
const original = childProcess.spawn;
let receipt;
let calls = 0;
childProcess.spawn = (executable, args) => {
  assert.equal(executable, process.execPath);
  assert.deepEqual(args, ['--prepare-model-textures', 'unused.json']);
  calls++;
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.kill = () => child.emit('close', 1);
  process.nextTick(() => {
    child.stdout.emit('data', Buffer.from(JSON.stringify(receipt)));
    child.emit('close', 0);
  });
  return child;
};
syncBuiltinESMExports();
try {
  const valid = {version:'native-texture-delivery/1',algorithm:'rgba8-image0.25.8-mip-f32/1',models:3,bytes:768*1024*1024,preparationMs:1};
  for (const bytes of [512*1024*1024+1,768*1024*1024]) {
    receipt = {...valid,bytes};
    assert.deepEqual(await prepareNativeTextures(process.execPath,'unused.json'),receipt);
  }
  for (const change of [{bytes:768*1024*1024+1},{bytes:0.5},{version:'native-texture-delivery/99'}]) {
    receipt = {...valid,...change};
    await assert.rejects(prepareNativeTextures(process.execPath,'unused.json'),error=>error.code==='TEXTURE_PREPARATION_RECEIPT');
  }
  assert.equal(calls,5);
  const shared = {...valid,version:'native-texture-delivery/2'};
  for (const change of [{models:0,bytes:0,preparationMs:0},{models:1024,bytes:768*1024*1024}]) {
    receipt = {...shared,...change};
    assert.deepEqual(await prepareNativeTextures(process.execPath,'unused.json'),receipt);
  }
  for (const change of [{bytes:768*1024*1024+1},{bytes:0.5},{models:1025},{models:-1},{bytes:-1},{preparationMs:-1},{algorithm:'rgba8-image0.25.8-mip-f32/99'}]) {
    receipt = {...shared,...change};
    await assert.rejects(prepareNativeTextures(process.execPath,'unused.json'),error=>error.code==='TEXTURE_PREPARATION_RECEIPT');
  }
  receipt = {...valid,algorithm:'rgba8-image0.25.8-mip-f32/99'};
  await assert.rejects(prepareNativeTextures(process.execPath,'unused.json'),error=>error.code==='TEXTURE_PREPARATION_RECEIPT');
  assert.equal(calls,15);
  console.log(JSON.stringify({status:'PASS',cases:15,originalCases:5,newCases:10,scope:'Original /1 assertions retained; explicit /2 zero and exact model/byte boundaries, excess and invalid values, unknown algorithm for both versions; mocked preparation child, not full-host acceptance.'}));
} finally {
  childProcess.spawn = original;
  syncBuiltinESMExports();
}
