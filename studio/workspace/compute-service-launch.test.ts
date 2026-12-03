import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { launchComputeService } from './compute-service-launch.ts';
import {
  discoverTaskService,
  serveTasks,
  TaskCoordinator,
  TaskRemoteError,
} from '../tasks/index.ts';

const root = await mkdtemp(resolve('artifacts/compute-service-launch-'));
const token = randomUUID() + randomUUID();
const endpoint = (identity: string) =>
  process.platform === 'win32'
    ? `\\\\.\\pipe\\compute-start-check-${identity}`
    : join(root, `${identity.slice(0, 24)}.sock`);
async function fixture(name: string, body: string) {
  const file = join(root, `${name}.mjs`);
  await writeFile(file, body);
  return pathToFileURL(file);
}

await test('service launch handshake and discovery preserve failure and election contracts', async (t) => {
  await t.test(
    'spawn and successful IPC send are insufficient; only matching ready completes startup',
    async () => {
      const receipt = join(root, 'ready.json');
      const entry = await fixture(
        'ready',
        `
      import { writeFileSync } from 'node:fs';
      process.once('message', input => {
        process.send({type:'ready',pid:process.pid + 1});
        setTimeout(() => {
          writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({pid:process.pid,storageDirectory:input.storageDirectory}));
          process.send({type:'ready',pid:process.pid});
          if(process.connected) process.disconnect();
        }, 80);
      });
    `,
      );
      await launchComputeService(entry, root, {
        endpoint: endpoint('ready'),
        token,
      });
      const observed = JSON.parse(await readFile(receipt, 'utf8'));
      assert.equal(observed.storageDirectory, root);
      assert(Number.isSafeInteger(observed.pid));
    },
  );

  await t.test(
    'unavailable keeps the child startup reason without exposing the secret',
    async () => {
      const entry = await fixture(
        'unavailable',
        `
      process.once('message', input => {
        process.send({type:'unavailable',code:'ENOENT',message:'missing fixed guard; secret=' + input.token});
        if(process.connected) process.disconnect();
      });
    `,
      );
      await assert.rejects(
        launchComputeService(entry, root, {
          endpoint: endpoint('absent'),
          token,
        }),
        (error: unknown) => {
          assert(error instanceof TaskRemoteError);
          assert.equal(error.code, 'ENOENT');
          assert.match(error.message, /missing fixed guard/);
          assert(!error.message.includes(token));
          assert.match(error.message, /\[redacted\]/);
          return true;
        },
      );
    },
  );

  await t.test(
    'early process termination is rejected rather than reported as started',
    async () => {
      const entry = await fixture(
        'early-exit',
        `process.once('message', () => process.exit(19));`,
      );
      await assert.rejects(
        launchComputeService(entry, root, {
          endpoint: endpoint('exit'),
          token,
        }),
        (error: unknown) => {
          assert(error instanceof TaskRemoteError);
          // Node may deliver IPC disconnect before the exit notification.
          assert(
            ['TASK_SERVICE_EXITED', 'TASK_SERVICE_DISCONNECTED'].includes(
              error.code,
            ),
          );
          assert.match(error.message, /before readiness/);
          return true;
        },
      );
    },
  );

  await t.test(
    'disconnect without ready is a bounded explicit startup failure',
    async () => {
      const entry = await fixture(
        'disconnect',
        `process.once('message', () => { process.disconnect(); setTimeout(() => {}, 50); });`,
      );
      await assert.rejects(
        launchComputeService(entry, root, {
          endpoint: endpoint('disconnect'),
          token,
        }),
        { code: 'TASK_SERVICE_DISCONNECTED' },
      );
    },
  );

  await t.test(
    'silent starter times out and releases its IPC ownership',
    async () => {
      const receipt = join(root, 'silent-disconnected.json');
      const entry = await fixture(
        'silent',
        `
      import { writeFileSync } from 'node:fs';
      process.once('message', () => {});
      process.once('disconnect', () => writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({disconnected:true})));
    `,
      );
      const began = performance.now();
      await assert.rejects(
        launchComputeService(entry, root, {
          endpoint: endpoint('silent'),
          token,
        }),
        { code: 'TASK_SERVICE_START_TIMEOUT' },
      );
      assert(performance.now() - began < 6000);
      const deadline = performance.now() + 1000;
      for (;;) {
        try {
          assert.deepEqual(JSON.parse(await readFile(receipt, 'utf8')), {
            disconnected: true,
          });
          break;
        } catch (error) {
          if (
            (error as NodeJS.ErrnoException).code !== 'ENOENT' ||
            performance.now() > deadline
          )
            throw error;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
      }
    },
  );

  await t.test(
    'discovery reports concrete child failure instead of only endpoint absence',
    async () => {
      const entry = await fixture(
        'discovery-failure',
        `
      process.once('message', () => {
        process.send({type:'unavailable',code:'ENOENT',message:'fixed native guard does not exist'});
        if(process.connected) process.disconnect();
      });
    `,
      );
      await assert.rejects(
        discoverTaskService({
          directory: join(root, 'failed-service'),
          endpoint,
          start: (connection) => launchComputeService(entry, root, connection),
        }),
        (error: unknown) => {
          assert(error instanceof TaskRemoteError);
          assert.equal(error.code, 'TASK_SERVICE_UNAVAILABLE');
          assert.match(
            (error.details as { cause: string }).cause,
            /ENOENT.*fixed native guard does not exist/,
          );
          return true;
        },
      );
    },
  );

  await t.test(
    'authenticated elected winner remains authoritative when our starter loses the bind race',
    async () => {
      const entry = await fixture(
        'losing-starter',
        `
      process.once('message', () => {
        process.send({type:'unavailable',code:'EADDRINUSE',message:'endpoint already owned'});
        if(process.connected) process.disconnect();
      });
    `,
      );
      const coordinator = new TaskCoordinator();
      let service: Awaited<ReturnType<typeof serveTasks>> | undefined;
      let lost: Promise<void> | undefined;
      const client = await discoverTaskService({
        directory: join(root, 'election'),
        endpoint,
        async start(connection) {
          service = await serveTasks({
            ...connection,
            coordinator,
            authorize() {},
            execute() {
              return {
                result: Promise.resolve(null),
                closed: Promise.resolve(),
                cancel() {},
              };
            },
            error() {
              return { code: 'FIXTURE', message: 'fixture' };
            },
          });
          lost = launchComputeService(entry, root, connection);
          return lost;
        },
      });
      try {
        assert(lost);
        await assert.rejects(lost, { code: 'EADDRINUSE' });
        await client.ping();
      } finally {
        client.close();
        await client.closed;
        coordinator.close();
        await service?.close();
      }
    },
  );
});
