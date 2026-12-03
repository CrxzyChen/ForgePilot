import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { decodeNativeHostReply } from '../studio/runtime-host/native-host-reply.ts';
import { NativeSessionHost } from '../studio/runtime-host/native-session-host.ts';
import { createHostPresentationDecoders } from '../studio/presentation/host-presentation-decoders.ts';

const base = resolve('artifacts/r10-native-reply-frame-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
class Transport extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdin = Object.assign(new EventEmitter(), {
    write: (_frame: string) => true,
  });
  kill() {
    queueMicrotask(() => this.emit('close', 0, null));
    return true;
  }
}
const transport = new Transport();
const client = new NativeRuntimeClient({
  executable: 'unused',
  projectRoot: '.',
  transport,
});
const wire =
  '{"ok":true,"result":{"negative":-0,"text":"中文😀","list":[-0,null],"__proto__":{"safe":true}}}\n';
for (const capture of [false, true]) {
  const pending = client.request({ op: 'checkpoint' }, capture);
  const bytes = Buffer.from(wire);
  // Fragment inside a multibyte sequence, not at a JS string boundary.
  const split = bytes.indexOf(Buffer.from('中')) + 1;
  transport.stdout.emit('data', bytes.subarray(0, split));
  transport.stdout.emit('data', bytes.subarray(split));
  const value = await pending;
  const frame = client.takeReplyFrame(value);
  assert.equal(frame, capture ? wire : undefined);
  assert.equal(
    client.takeReplyFrame(value),
    undefined,
    'capture is consumed once',
  );
  if (frame) {
    const decoded = decodeNativeHostReply('checkpoint', {
      nativeFrame: frame,
    }) as Record<string, unknown>;
    assert.deepEqual(decoded, value);
    assert(Object.is(decoded.negative, -0));
    assert.equal(
      Object.hasOwn(
        Object.getOwnPropertyDescriptor(decoded, 'negative')!,
        'value',
      ),
      true,
    );
    assert.equal(Object.getPrototypeOf(decoded), Object.prototype);
    assert.equal(Object.hasOwn(decoded, '__proto__'), true);
  }
}
const queuedPlain = client.request({ op: 'checkpoint' });
const queuedFramed = client.request({ op: 'checkpoint' }, true);
transport.stdout.emit('data', Buffer.from(wire));
assert.equal(client.takeReplyFrame(await queuedPlain), undefined);
transport.stdout.emit('data', Buffer.from(wire));
assert.equal(client.takeReplyFrame(await queuedFramed), wire);
const failed = client.request({ op: 'checkpoint' }, true);
const rejection = assert.rejects(failed, { code: 'NATIVE_TEST_REJECTED' });
transport.stdout.emit(
  'data',
  Buffer.from('{"ok":false,"error":{"code":"NATIVE_TEST_REJECTED"}}\n'),
);
await rejection;
const retainedPromise = client.request({ op: 'checkpoint' }, true);
transport.stdout.emit('data', Buffer.from(wire));
const retained = await retainedPromise;
await client.dispose();
assert.equal(
  client.takeReplyFrame(retained),
  undefined,
  'dispose releases captured frames',
);
const ordinary = { missing: undefined, negative: -0 };
assert.equal(decodeNativeHostReply('observe', { value: ordinary }), ordinary);
const invalid = [
  {},
  { nativeFrame: 7 },
  { nativeFrame: '{' },
  { nativeFrame: 'null' },
  { nativeFrame: '[]' },
  { nativeFrame: '{"ok":false,"result":{}}' },
  { nativeFrame: '{"ok":true}' },
  { nativeFrame: wire, value: {} },
];
for (const message of invalid)
  assert.throws(() => decodeNativeHostReply('advance', message), {
    code: 'NATIVE_HOST_PROTOCOL',
  });
assert.throws(() => decodeNativeHostReply('observe', { nativeFrame: wire }), {
  code: 'NATIVE_HOST_PROTOCOL',
});

assert.throws(
  () =>
    decodeNativeHostReply('checkpoint', {
      nativeFrame: 'x'.repeat(256 * 1024 * 1024 + 1),
    }),
  { code: 'NATIVE_HOST_PROTOCOL' },
);

// Inject a malformed frame through a real worker while the host owns a real child.
const worker = join(output, 'fault-worker.mjs');
writeFileSync(
  worker,
  `import {parentPort} from 'node:worker_threads';
parentPort.on('message', m => {
 if(m.kind==='native-pid')parentPort.postMessage({kind:'reply',id:0,value:{pid:m.pid,scenePath:'scenes/main.game.json',seed:7,inputActions:{}},tick:0});
 if(m.kind==='request')parentPort.postMessage({kind:'reply',id:m.id,nativeFrame:'{',tick:999});
});
parentPort.postMessage({kind:'native-start'});
`,
);
const host = await NativeSessionHost.open(
  process.cwd(),
  resolve('target/debug/game-runtime.exe'),
  {},
  { workerUrl: pathToFileURL(worker), decoders: createHostPresentationDecoders },
);
const pid = host.pid!;
const operations = [host.advance([[]]), host.checkpoint()];
await Promise.all(
  operations.map((p) => assert.rejects(p, { code: 'NATIVE_HOST_PROTOCOL' })),
);
await host.close();
assert.equal(host.tick, 0, 'malformed reply cannot commit its tick');
assert.deepEqual(host.residency, { worker: 0, native: 0, requests: 0 });
assert.throws(() => process.kill(pid, 0));
await NativeSessionHost.shutdownIdleWorkers();
const files = [
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/runtime-host/native-host-reply.ts',
  'studio/presentation/host-presentation-decoders.ts',
  'scripts/check-r10-native-reply-frame.ts',
  'docs/testing/R10-NATIVE-REPLY-FRAME-v1.json',
  'target/debug/game-runtime.exe',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      checks: [
        'opt-in only',
        'consume once',
        'queued requests keep independent capture selection',
        'native error propagated',
        'oversized forwarded frame rejected before parsing',
        'fragmented UTF8',
        'negative zero',
        'own __proto__ data',
        'immediate properties',
        'dispose releases captured frames',
        'ordinary values unchanged',
        'invalid envelope and operation rejected',
        'real worker fault rejects pending and kills native child without tick commit',
      ],
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  'PASS native reply frame capture and owner failure cleanup',
  output,
);
