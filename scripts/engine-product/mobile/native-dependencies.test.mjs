import assert from 'node:assert/strict';
import {androidDependencies} from '../../../packaging/mobile/native-dependencies.mjs';
const needed=name=>`0x0000000000000001 (NEEDED) Shared library: [${name}]\n`;
assert.deepEqual(androidDependencies(needed('libc.so')+needed('libc++_shared.so')),{needed:['libc.so','libc++_shared.so'],bundled:['libc++_shared.so']});
assert.deepEqual(androidDependencies(needed('libc.so')+needed('libm.so')).bundled,[]);
for(const name of ['libhidden.so','../libc++_shared.so','/tmp/libc.so'])assert.throws(()=>androidDependencies(needed(name)),/MOBILE_NATIVE_DEPENDENCY_UNSUPPORTED/);
assert.throws(()=>androidDependencies(needed('libc.so').repeat(33)),/CAPACITY/);
assert.throws(()=>androidDependencies('x'.repeat(1048577)),/CAPACITY/);
console.log('PASS Android native dependency closure: system/NDK distinction, unknown/path escape and bounded table rejection');
