import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { prepareNativeRequest, nativePreparedRequestWork } from '../studio/compiler/native-prepared-request.ts';
import { prepareNativeSessionDefinition, prepareNativeProjectDefinition, nativeDefinitionWork } from '../studio/compiler/native-project-loader.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

class Transport extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  frames: string[] = [];
  stdin = Object.assign(new EventEmitter(), {
    write: (frame: string) => {
      this.frames.push(frame);
      return true;
    },
  });
  kill() {
    queueMicrotask(() => this.emit('close', 0, null));
    return true;
  }
  reply(value: unknown) {
    this.stdout.emit(
      'data',
      Buffer.from(JSON.stringify({ ok: true, result: value }) + '\n'),
    );
  }
}
const base = resolve('artifacts/r10-native-prepared-open-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const root = join(output, 'project');
createNativeAccessFixture(root);
const input = { text: '中文😀\n', values: [-0, 1, null] };
const original = structuredClone(input);
const packet = prepareNativeRequest(input);
input.text = 'mutated';
assert.equal(
  packet.frame,
  JSON.stringify({ protocol: 'native-session/6', command: original }) + '\n',
);
assert.equal(packet.bytes, Buffer.byteLength(packet.frame));
assert(Object.isFrozen(packet));
assert.throws(() => {
  (packet as { bytes: number }).bytes = 0;
}, TypeError);
const transport = new Transport();
const client = new NativeRuntimeClient({
  executable: 'unused',
  projectRoot: root,
  transport,
  maxFrameBytes: packet.bytes * 2 - 1,
});
try {
  for (const invalid of [
    undefined,
    null,
    {},
    Object.freeze({ ...packet }),
    new Proxy(packet, {
      get() {
        throw Error('untrusted getter accessed');
      },
    }),
  ])
    await assert.rejects(client.requestPrepared(invalid as typeof packet), {
      code: 'NATIVE_CLIENT_REQUEST',
    });
  await assert.rejects(client.requestPrepared({ ...packet, bytes: 0 }), {
    code: 'NATIVE_CLIENT_REQUEST',
  });
  assert.equal(transport.frames.length, 0);
  assert.equal(client.residency.queuedBytes, 0);
  const first = client.requestPrepared(packet);
  await assert.rejects(client.requestPrepared(packet), {
    code: 'NATIVE_CLIENT_QUEUE_LIMIT',
  });
  assert.equal(client.residency.queuedBytes, packet.bytes);
  transport.reply('prepared');
  assert.equal(await first, 'prepared');
  const ordinary = client.request(original);
  transport.reply('ordinary');
  await ordinary;
  assert.equal(transport.frames[0], transport.frames[1]);
  const rejected = client.requestPrepared(packet);
  transport.stdout.emit(
    'data',
    Buffer.from(
      '{"ok":false,"error":{"code":"SDK_WRITE_DENIED","detail":"fixture"}}\n',
    ),
  );
  await assert.rejects(rejected, { code: 'SDK_WRITE_DENIED' });
} finally {
  await client.dispose();
}
await assert.rejects(client.requestPrepared(packet), {
  code: 'NATIVE_CLIENT_DISPOSED',
});
assert.equal(client.residency.queuedBytes, 0);

const firstDefinition = prepareNativeSessionDefinition(root);
const workBefore = nativePreparedRequestWork();
for (let i = 0; i < 20; i++)
  assert.equal(
    prepareNativeSessionDefinition(root).preparedOpen,
    firstDefinition.preparedOpen,
  );
assert.deepEqual(nativePreparedRequestWork(), workBefore);
assert.equal(
  firstDefinition.preparedOpen.frame,
  JSON.stringify({
    protocol: 'native-session/6',
    command: firstDefinition.command,
  }) + '\n',
);
const publicDefinition = prepareNativeProjectDefinition(root);
publicDefinition.command.seed = 999;
assert.equal(firstDefinition.command.seed, 7);
assert(!('preparedOpen' in publicDefinition));
let openSerializations = 0;
const stringify = JSON.stringify;
JSON.stringify = ((...args: unknown[]) => {
  const value = args[0] as
    | { protocol?: string; command?: { op?: string } }
    | undefined;
  if (value?.protocol === 'native-session/6' && value.command?.op === 'open')
    openSerializations++;
  return Reflect.apply(stringify, JSON, args);
}) as typeof JSON.stringify;
try {
  for (const options of [
    { observe: true },
    { observe: true, seed: 99 },
    { observe: true, observeTiming: true },
  ]) {
    const session = await NativeProjectSession.open(
      root,
      resolve('target/debug/game-runtime.exe'),
      options,
    );
    try {
      assert.equal(session.seed, 'seed' in options ? 99 : 7);
      const advanced = await session.advance([[], []]);
      assert.equal(advanced.failure, null);
      assert.equal(advanced.timing !== undefined, 'observeTiming' in options);
      const saved = await session.checkpoint();
      await session.restore(saved);
      assert.deepEqual(await session.checkpoint(), saved);
    } finally {
      await session.close();
    }
  }
} finally {
  JSON.stringify = stringify;
}
assert.equal(
  openSerializations,
  2,
  'Only explicit seed/timing overrides serialize a new open frame',
);
assert.deepEqual(
  nativePreparedRequestWork(),
  workBefore,
  'Warm real opens and overrides must not regenerate the cached default packet',
);
const manifestPath = join(root, 'scripts/runtime.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
manifest.seed = 8;
writeFileSync(manifestPath, JSON.stringify(manifest));
const changed = prepareNativeSessionDefinition(root);
assert.notEqual(changed.preparedOpen, firstDefinition.preparedOpen);
assert.equal(JSON.parse(changed.preparedOpen.frame).command.seed, 8);
assert.equal(JSON.parse(firstDefinition.preparedOpen.frame).command.seed, 7);
assert.equal(nativePreparedRequestWork().encodings, workBefore.encodings + 1);
const charged = nativeDefinitionWork();
assert(charged.chargedBytes > changed.preparedOpen.frame.length * 2);
assert(charged.chargedBytes <= 8 * 1024 * 1024);
const files = [
  'studio/compiler/native-prepared-request.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/compiler/native-definition-cache.ts',
  'studio/runtime-host/native-project-session.ts',
  'scripts/check-r10-native-prepared-open.ts',
  'docs/testing/R10-NATIVE-PREPARED-OPEN-v1.json',
  'target/debug/game-runtime.exe',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      stableDefinitionReuses: 20,
      openSerializations,
      packetBytes: firstDefinition.preparedOpen.bytes,
      work: nativePreparedRequestWork(),
      definitionCache: charged,
      hashes: Object.fromEntries(
        files.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log('PASS prepared native open requests', output);
