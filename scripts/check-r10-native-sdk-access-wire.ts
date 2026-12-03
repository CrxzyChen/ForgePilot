import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { validNativeSdkAccessWork } from '../studio/runtime-host/native-sdk-access-work.ts';
import { type NativeSdkAccessWork } from '../studio/contracts/session-data.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-sdk-access-wire-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const projects = [false, true].map((fail) => {
  const project = join(output, fail ? 'failed' : 'ordinary');
  const files = createNativeAccessFixture(project).map((file) =>
    join(project, file),
  );
  if (fail) {
    const script = join(project, 'scripts/work.ts');
    writeFileSync(
      script,
      readFileSync(script, 'utf8').replace(
        '\n}};',
        "\nif(ctx.tick===3)throw Error('counter failure fixture');\n}};",
      ),
    );
  }
  return { project, files, fail };
});
const sources = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    binary,
    'scripts/check-r10-native-sdk-access-wire.ts',
    'scripts/r10/native-access-fixture.ts',
    'docs/testing/R10-NATIVE-SDK-ACCESS-WIRE-v1.json',
    ...projects.flatMap((p) => p.files),
  ]),
].sort();
const fingerprint = () =>
  Object.fromEntries(
    sources.map((path) => [
      path,
      createHash('sha256').update(readFileSync(path)).digest('hex'),
    ]),
  );
const before = fingerprint();
writeFileSync(
  join(output, 'inputs-before.json'),
  JSON.stringify(before, null, 2),
);
const runs: unknown[] = [];
function expected(ticks: number): NativeSdkAccessWork {
  return {
    version: 'native-sdk-access-counters/1',
    read_field: 2048 * ticks,
    write_field: 256 * ticks,
    read_batch: 0,
    write_batch: 0,
    read_view: 0,
    view_read: 0,
    overflowed: false,
  };
}
let failure: string | undefined;
try {
  const good = expected(1);
  assert.ok(validNativeSdkAccessWork(undefined, false));
  assert.ok(validNativeSdkAccessWork(good, true));
  assert.ok(!validNativeSdkAccessWork(good, false));
  for (const bad of [
    undefined,
    null,
    {},
    [],
    { ...good, version: 'unknown' },
    { ...good, extra: 1 },
    { ...good, overflowed: 1 },
    { ...good, overflowed: true },
    ...[-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, '1'].map(
      (read_field) => ({ ...good, read_field }),
    ),
    ...Object.keys(good).map((key) =>
      Object.fromEntries(Object.entries(good).filter(([k]) => k !== key)),
    ),
  ])
    assert.equal(validNativeSdkAccessWork(bad, true), false);
  assert.ok(
    validNativeSdkAccessWork(
      { ...good, read_field: Number.MAX_SAFE_INTEGER, overflowed: true },
      true,
    ),
  );
  for (let repetition = 0; repetition < 3; repetition++) {
    for (const [kind, Factory] of [
      ['direct', NativeProjectSession],
      ['worker', NativeSessionHost],
    ] as const) {
      for (const { project, fail } of projects) {
        let reference: unknown;
        for (const observeSdkAccess of [false, true]) {
          const session = await Factory.open(project, binary, {
            observe: true,
            observeSdkAccess,
          });
          try {
            const initial = await session.checkpoint();
            const receipt = await session.advance(
              Array.from({ length: 8 }, () => []),
            );
            assert.equal(receipt.failure !== null, fail);
            assert.equal(receipt.next_tick, fail ? 3 : 8);
            assert.equal(
              Object.hasOwn(receipt, 'sdk_access_work'),
              observeSdkAccess,
            );
            if (observeSdkAccess)
              assert.deepEqual(receipt.sdk_access_work, expected(fail ? 4 : 8));
            const saved = await session.checkpoint();
            if (!observeSdkAccess) reference = saved;
            else assert.deepEqual(saved, reference);
            assert.ok(!JSON.stringify(saved).includes('sdk_access_work'));
            await session.restore(fail ? initial : saved);
            const resumed = await session.advance([[]]);
            assert.equal(resumed.failure, null);
            if (observeSdkAccess)
              assert.deepEqual(resumed.sdk_access_work, expected(1));
            else assert.equal(resumed.sdk_access_work, undefined);
            // Worker summary transport must preserve the same validated diagnostics.
            if (session instanceof NativeSessionHost) {
              const summary = await session.advanceSummary([[]]);
              assert.deepEqual(
                summary.sdk_access_work,
                observeSdkAccess ? expected(2) : undefined,
              );
            }
            runs.push({
              repetition,
              kind,
              fail,
              observeSdkAccess,
              pid: session.pid,
              nextTick: receipt.next_tick,
              counters: receipt.sdk_access_work,
              resumed: resumed.sdk_access_work,
            });
          } finally {
            await session.close();
          }
        }
      }
    }
  }
  // Exercise actual JSON-lines retry, not only the in-process receipt cache.
  const project = projects[0]!.project;
  const client = new NativeRuntimeClient({
    projectRoot: project,
    executable: binary,
  });
  try {
    const opened = await client.request<{ session: string; revision: string }>({
      ...prepareNativeSessionDefinition(project).command,
      observe_sdk_access: true,
    });
    const request = {
      protocol: 'native-session/6',
      session: opened.session,
      revision: opened.revision,
      sequence: 0,
      expected_tick: 0,
      ticks: 1,
      inputs: [[]],
    };
    const first = await client.request<{
      sdk_access_work: NativeSdkAccessWork;
    }>({ op: 'advance', request });
    assert.deepEqual(first.sdk_access_work, expected(1));
    assert.deepEqual(await client.request({ op: 'advance', request }), first);
    await assert.rejects(
      client.request({
        op: 'advance',
        request: { ...request, ticks: 2, inputs: [[], []] },
      }),
      { code: 'SDK_REQUEST_CONFLICT' },
    );
    const next = await client.request<{ sdk_access_work: NativeSdkAccessWork }>(
      { op: 'advance', request: { ...request, sequence: 1, expected_tick: 1 } },
    );
    assert.deepEqual(next.sdk_access_work, expected(2));
    runs.push({ kind: 'json-lines-retry', counters: next.sdk_access_work });
  } finally {
    await client.dispose();
  }
  // Fault injection at the decoded client boundary; underlying execution is real.
  for (const mode of ['missing', 'negative'] as const) {
    class CorruptClient extends NativeRuntimeClient {
      override async request<T = unknown>(
        command: unknown,
        captureReplyFrame = false,
        options?: { preserveSignedZero?: boolean },
      ): Promise<T> {
        const value = await super.request<T>(
          command,
          captureReplyFrame,
          options,
        );
        if ((command as { op?: string }).op === 'advance') {
          const receipt = value as { sdk_access_work?: NativeSdkAccessWork };
          if (mode === 'missing') delete receipt.sdk_access_work;
          else receipt.sdk_access_work!.read_field = -1;
        }
        return value;
      }
    }
    const client = new CorruptClient({
      projectRoot: project,
      executable: binary,
    });
    const session = await NativeProjectSession.open(project, binary, {
      client,
      observeSdkAccess: true,
    });
    try {
      await assert.rejects(session.advance([[]]), {
        code: 'NATIVE_LIFECYCLE_RESPONSE',
      });
      await assert.rejects(client.request({ op: 'checkpoint' }), {
        code: 'NATIVE_CLIENT_DISPOSED',
      });
      runs.push({ kind: 'corrupted-receipt', mode, rejected: true });
    } finally {
      await session.close();
    }
  }
  assert.deepEqual(fingerprint(), before);
} catch (error) {
  failure = String(error);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
const after = fingerprint();
writeFileSync(
  join(output, 'inputs-after.json'),
  JSON.stringify(after, null, 2),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      failure,
      runs,
      inputs: before,
      scope:
        'Direct/worker debug host diagnostics; not MCP/UI discovery, physics/scene transitions or Release performance qualification.',
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({
    output,
    status: failure ? 'FAIL' : 'PASS',
    runs: runs.length,
    failure,
  }),
);
if (failure) process.exitCode = 1;
