import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isSuccessfulNativeReplyFrame as scanCheckpointFrame } from '../studio/runtime-host/adapters/native-reply-scan.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
const base = resolve('artifacts/r10-native-checkpoint-forward-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
class Transport extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = Object.assign(new EventEmitter(), { write: () => true });
  kill() {
    queueMicrotask(() => this.emit('close', 0, null));
    return true;
  }
}
const t = new Transport(),
  client = new NativeRuntimeClient({
    executable: 'unused',
    projectRoot: '.',
    transport: t,
  });
const wire =
  '{"ok":true,"result":{"n":-0,"text":"中文😀","__proto__":{"safe":true}}}\n';
const framed = client.requestFrame({ op: 'checkpoint' }),
  normal = client.request({ op: 'checkpoint' }),
  error = client.requestFrame({ op: 'checkpoint' });
const errorCheck = assert.rejects(error, {
  code: 'FIXTURE_ERROR',
  message: 'detail',
});
const bytes = Buffer.from(wire),
  split = bytes.indexOf(Buffer.from('中')) + 1;
t.stdout.emit('data', bytes.subarray(0, split));
t.stdout.emit('data', bytes.subarray(split));
assert.equal(await framed, wire);
t.stdout.emit('data', bytes);
assert(Object.is((await normal).n, -0));
t.stdout.emit(
  'data',
  Buffer.from(
    '{"ok":false,"error":{"code":"FIXTURE_ERROR","detail":"detail"}}\n',
  ),
);
await errorCheck;
assert.equal(client.residency.activeRequests, 0);
assert.equal(client.residency.responseBufferBytes, 0);
await client.dispose();
for (const malformed of [
  '{"ok":true,"result":[1,]}\n',
  '{"ok":true,"result":{},"ignored":"\\q"}\n',
  '{"ok":true}\n',
  '{"ok":true,"result":{} }garbage\n',
]) {
  const tr = new Transport(),
    c = new NativeRuntimeClient({
      executable: 'unused',
      projectRoot: '.',
      transport: tr,
    });
  const pending = assert.rejects(c.requestFrame({ op: 'checkpoint' }), {
    code: 'NATIVE_CLIENT_RESPONSE',
  });
  tr.stdout.emit('data', Buffer.from(malformed));
  await pending;
  await c.closed;
  assert.equal(c.residency.responseBufferBytes, 0);
}
let seed = 7;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
const value = (depth) => {
  const k = Math.floor(random() * (depth ? 7 : 4));
  if (k === 0) return null;
  if (k === 1) return random() < 0.5;
  if (k === 2) return (random() - 0.5) * 1e20;
  if (k === 3)
    return ['中文😀', '\\"\n\t', '\ud800', '', String(random())][
      Math.floor(random() * 5)
    ];
  if (k === 4) return [value(depth - 1), value(depth - 1)];
  return { a: value(depth - 1), b: value(depth - 1) };
};
let checks = 0;
const check = (text) => {
  let expected = false,
    actual = false;
  try {
    const v = JSON.parse(text);
    expected = !!v && v.ok === true && Object.hasOwn(v, 'result');
  } catch {}
  try {
    actual = scanCheckpointFrame(text);
  } catch {}
  assert.equal(actual, expected, text);
  checks++;
};
const gold = [
  '{"ok":true,"result":-0}',
  '{"ok":false,"result":{},"ok":true}',
  '{"ok":true,"result":{},"ok":null}',
  '{"\\u006fk":true,"res\\u0075lt":1}',
  '{"ok":true,"result":{"__proto__":{"a":1}}}',
  '{"ok":true,"result":1e999}',
  '{"ok":true,"result":' + '['.repeat(500) + '0' + ']'.repeat(500) + '}',
];
for (const s of gold) check(s);
for (let j = 0; j < 1000; j++) {
  const text = JSON.stringify({ ok: true, result: value(4) });
  check(text);
  for (let k = 0; k < 10; k++) {
    const at = Math.floor(random() * text.length);
    check(text.slice(0, at));
    check(
      text.slice(0, at) +
        ['"', '\\', '\u0001', ',', ']', '0'][Math.floor(random() * 6)] +
        text.slice(at),
    );
  }
}

const project = join(output, 'project');
createNativeAccessFixture(project);
const worker = join(output, 'worker.mjs');
writeFileSync(
  worker,
  `import assert from 'node:assert/strict';const parse=JSON.parse;JSON.parse=(text,...args)=>{if(typeof text==='string'&&text.includes('"components":[[{'))throw Error('Intermediate checkpoint object graph');return parse(text,...args);};assert.throws(()=>JSON.parse('{"components":[[{"component":"fixture:test"}]]}'),/Intermediate checkpoint/);await import(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)});`,
);
const hostPath = resolve('studio/runtime-host/native-session-host.ts');
const source = readFileSync(hostPath, 'utf8')
  .replace(/from '([^']+)'/g, (m, s) =>
    s.startsWith('.')
      ? `from ${JSON.stringify(pathToFileURL(resolve(dirname(hostPath), s)).href)}`
      : m,
  )
  .replace(
    "new URL('./native-session-worker.ts', import.meta.url)",
    `new URL(${JSON.stringify(pathToFileURL(worker).href)})`,
  );
const isolatedHost = join(output, 'host.ts');
writeFileSync(isolatedHost, source);
const { NativeSessionHost: GuardedHost } = await import(
  pathToFileURL(isolatedHost).href
);
let expected;
try {
  for (const Factory of [NativeSessionHost, GuardedHost]) {
    const s = await Factory.open(
      project,
      resolve('target/debug/game-runtime.exe'),
      { observe: true },
    );
    try {
      await s.advance(Array.from({ length: 8 }, () => []));
      const cp = await s.checkpoint();
      assert.equal(cp.components.length, 512);
      assert.equal(cp.tick, 8);
      if (expected) assert.deepEqual(cp, expected);
      else expected = structuredClone(cp);
      cp.components[0][1].value.updates = 999;
      assert.deepEqual(await s.checkpoint(), expected);
      await s.advance([[]]);
      await s.restore(expected);
      assert.deepEqual(await s.checkpoint(), expected);
      await s.advance([[]]);
      assert.equal((await s.checkpoint()).tick, 9);
    } finally {
      await s.close();
    }
    assert.deepEqual(s.residency, { worker: 0, native: 0, requests: 0 });
  }
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
  await GuardedHost.shutdownIdleWorkers();
}
const files = [
  'studio/runtime-host/adapters/native-reply-scan.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/runtime-session-worker.ts',
  hostPath,
  worker,
  isolatedHost,
  'scripts/check-r10-native-checkpoint-forward.mjs',
  'docs/testing/R10-NATIVE-CHECKPOINT-FORWARD-v1.json',
  'target/debug/game-runtime.exe',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      checks,
      hashes: Object.fromEntries(
        files.map((f) => [
          f,
          createHash('sha256').update(readFileSync(f)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS checkpoint forwarding and syntax corpus', output);
