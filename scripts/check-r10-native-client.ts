import assert from 'node:assert/strict';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';

function helper(code: string, extra = {}) {
  return new NativeRuntimeClient({
    executable: process.execPath,
    args: ['-e', code],
    projectRoot: process.cwd(),
    ...extra,
  });
}
const ordered = helper(
  `let n=0;require('readline').createInterface({input:process.stdin}).on('line',line=>{const c=JSON.parse(line).command;setTimeout(()=>console.log(JSON.stringify(c.reject?{ok:false,error:{code:'TEST_REJECT',detail:'test'}}:{ok:true,result:{n:n++,value:c.value}})),10);});`,
);
try {
  assert.deepEqual(ordered.work, {
    dispatchedRequests: 0,
    dispatchedBytes: 0,
    receivedBytes: 0,
  });
  const replies = await Promise.all(
    [1, 2, 3].map((value) => ordered.request({ value })),
  );
  assert.deepEqual(replies, [
    { n: 0, value: 1 },
    { n: 1, value: 2 },
    { n: 2, value: 3 },
  ]);
  await assert.rejects(ordered.request({ reject: true }), {
    code: 'TEST_REJECT',
  });
  assert.deepEqual(await ordered.request({ value: 4 }), { n: 3, value: 4 });
  const expectedBytes = [
    ...[1, 2, 3].map((value) => ({ value })),
    { reject: true },
    { value: 4 },
  ].reduce(
    (sum, command) =>
      sum +
      Buffer.byteLength(
        JSON.stringify({ protocol: 'native-session/6', command }) + '\n',
      ),
    0,
  );
  assert.equal(ordered.work.dispatchedRequests, 5);
  assert.equal(ordered.work.dispatchedBytes, expectedBytes);
  assert(ordered.work.receivedBytes > 0);
  const copy = ordered.work;
  copy.dispatchedRequests = 999;
  assert.equal(ordered.work.dispatchedRequests, 5);
} finally {
  await ordered.dispose();
}

for (const [code, expected, extra] of [
  [
    `process.stdin.on('data',()=>console.log('bad-json'));`,
    'NATIVE_CLIENT_RESPONSE',
    {},
  ],
  [`process.stdin.on('data',()=>process.exit(7));`, 'NATIVE_CLIENT_EXIT', {}],
  [
    `process.stdin.on('data',()=>process.stdout.write('x'.repeat(1024)));`,
    'NATIVE_CLIENT_OUTPUT',
    { maxFrameBytes: 256 },
  ],
  [`process.stdin.resume();`, 'NATIVE_CLIENT_TIMEOUT', { timeoutMs: 1000 }],
] as const) {
  const client = helper(code, extra);
  const first = assert.rejects(client.request({}), { code: expected });
  const second = assert.rejects(client.request({}), { code: expected });
  await Promise.all([first, second, client.closed]);
  await client.dispose();
}
const emptyResidency = {
  childProcesses: 0,
  activeRequests: 0,
  queuedRequests: 0,
  queuedBytes: 0,
  responseBufferBytes: 0,
  timeoutHandles: 0,
};
assert.deepEqual(ordered.residency, emptyResidency);
const bounded = helper('process.stdin.resume();', { maxQueuedRequests: 1 });
const pending = assert.rejects(bounded.request({}), {
  code: 'NATIVE_CLIENT_DISPOSED',
});
await assert.rejects(bounded.request({}), {
  code: 'NATIVE_CLIENT_QUEUE_LIMIT',
});
assert.equal(bounded.residency.childProcesses, 1);
assert.equal(bounded.residency.activeRequests, 1);
assert.equal(bounded.residency.timeoutHandles, 1);
assert(bounded.residency.queuedBytes > 0);
await bounded.dispose();
await pending;
assert.deepEqual(bounded.residency, emptyResidency);
await assert.rejects(bounded.request({}), { code: 'NATIVE_CLIENT_DISPOSED' });
const bytes = helper('process.stdin.resume();', { maxFrameBytes: 128 });
await assert.rejects(bytes.request({ text: 'x'.repeat(256) }), {
  code: 'NATIVE_CLIENT_QUEUE_LIMIT',
});
assert.equal(bytes.work.dispatchedRequests, 0);
await bytes.dispose();
const missing = new NativeRuntimeClient({
  executable: `${process.cwd()}/missing-native-runtime-r10.exe`,
  projectRoot: process.cwd(),
});
await assert.rejects(missing.request({}), { code: 'NATIVE_CLIENT_START' });
await missing.closed;
console.log(
  'PASS native client: ordered queue, structured rejection, malformed/oversized output, timeout, exit, capacity and dispose',
);
