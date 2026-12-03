import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import { runEngineGate } from './evidence.ts';

const base = resolve(
  'artifacts/engine-functional/r16-native-startup-retirement',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const missing = join(out, 'absent-runtime.exe');
assert.equal(existsSync(missing), false);
const empty = {
  childProcesses: 0,
  activeRequests: 0,
  queuedRequests: 0,
  queuedBytes: 0,
  responseBufferBytes: 0,
  timeoutHandles: 0,
};
async function closed(client: NativeRuntimeClient) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      client.closed,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(Error('Native close event not received')),
          5000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
  assert.deepEqual(client.residency, empty);
}
function failedClient() {
  return new NativeRuntimeClient({
    executable: missing,
    projectRoot: out,
    timeoutMs: 1000,
  });
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  process.argv[2] === '--baseline'
    ? 'native-startup-retirement-baseline'
    : 'native-startup-retirement',
  process.argv[2] === '--baseline'
    ? 'BASELINE'
    : 'FAILED_SPAWN_RETIREMENT_NOT_EXECUTION_SUCCESS',
  [
    {
      id: 'missing-executable-immediate-dispose-retires-without-kill-error',
      async run() {
        const client = failedClient();
        const pending = Promise.allSettled([
          client.request({ op: 'open' }),
          client.request({ op: 'snapshot' }),
        ]);
        try {
          assert.equal(client.pid, undefined);
          const retired = client.dispose();
          assert(retired instanceof Promise);
          await retired;
          const results = await pending;
          assert(
            results.every(
              (r) =>
                r.status === 'rejected' &&
                r.reason.code === 'NATIVE_CLIENT_DISPOSED',
            ),
          );
          await assert.rejects(client.request({ op: 'snapshot' }), {
            code: 'NATIVE_CLIENT_DISPOSED',
          });
          await client.dispose();
          return {
            pid: client.pid ?? null,
            pendingErrors: results.map((r) =>
              r.status === 'rejected' ? r.reason.code : null,
            ),
            repeatedDispose: true,
          };
        } finally {
          await pending;
          await closed(client);
        }
      },
    },
    {
      id: 'missing-executable-start-error-rejects-all-pending',
      async run() {
        const client = failedClient();
        try {
          const results = await Promise.allSettled([
            client.request({ op: 'open' }),
            client.request({ op: 'snapshot' }),
          ]);
          assert(
            results.every(
              (r) =>
                r.status === 'rejected' &&
                r.reason.code === 'NATIVE_CLIENT_START',
            ),
          );
          await client.dispose();
          await assert.rejects(client.request({ op: 'snapshot' }), {
            code: 'NATIVE_CLIENT_START',
          });
          return {
            pendingErrors: results.map((r) =>
              r.status === 'rejected' ? r.reason.code : null,
            ),
          };
        } finally {
          await closed(client);
        }
      },
    },
    {
      id: 'pidless-injected-transport-still-retires-through-kill',
      async run() {
        class Transport extends EventEmitter {
          stdin = Object.assign(new EventEmitter(), { write: () => true });
          stdout = new EventEmitter();
          stderr = new EventEmitter();
          kills = 0;
          kill() {
            this.kills++;
            this.emit('close', 0, null);
            return true;
          }
        }
        const transport = new Transport();
        const client = new NativeRuntimeClient({
          executable: missing,
          projectRoot: out,
          transport,
        });
        await client.dispose();
        await client.dispose();
        await closed(client);
        assert.equal(transport.kills, 1);
        return { kills: transport.kills, zeroResidency: true };
      },
    },
    {
      id: 'successful-direct-child-still-terminates-on-dispose',
      async run() {
        const client = new NativeRuntimeClient({
          executable: process.execPath,
          projectRoot: out,
          args: ['-e', 'setInterval(() => {}, 1000)'],
        });
        assert(Number.isSafeInteger(client.pid));
        const pid = client.pid;
        await client.dispose();
        await closed(client);
        assert.throws(() => process.kill(pid!, 0), { code: 'ESRCH' });
        return { pid, processGone: true, zeroResidency: true };
      },
    },
  ],
  [
    process.argv[1]!,
    'docs/testing/R16-NATIVE-STARTUP-RETIREMENT.json',
    'studio/runtime-host/adapters/native-runtime-client.ts',
    'studio/contracts/project.ts',
    'studio/runtime-host/native-json-number.ts',
    'studio/runtime-host/adapters/native-reply-scan.ts',
    'studio/compiler/native-prepared-request.ts',
    'studio/compiler/native-ui-prepared-source-v2.ts',
    process.execPath,
  ],
);
