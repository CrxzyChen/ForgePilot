import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  symlinkSync,
  existsSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { recoverComputeScratch } from '../studio/runtime-host/compute-scratch.ts';
import { TaskCoordinator, serveTasks, connectTaskClient } from '../studio/tasks/index.ts';

const output = mkdtempSync(resolve('artifacts/r9-compute-scratch-'));
const temporary = join(output, 'temporary');
mkdirSync(temporary);
for (const length of [0, 11, 95]) {
  const interruptedEndpoint = `interrupted-${length}`;
  const identity = createHash('sha256')
    .update(interruptedEndpoint)
    .digest('hex');
  const directory = join(temporary, `fp-compute-${identity.slice(0, 24)}`);
  const expected = JSON.stringify({ version: 1, endpointHash: identity });
  mkdirSync(directory);
  writeFileSync(join(directory, '.owner.pending'), expected.slice(0, length));
  await recoverComputeScratch(interruptedEndpoint, temporary);
  assert.equal(readFileSync(join(directory, '.owner.json'), 'utf8'), expected);
  assert.equal(existsSync(join(directory, '.owner.pending')), false);
}
const endpoint = `scratch-${randomUUID()}`;
const first = await recoverComputeScratch(endpoint, temporary);
const scratch = join(first.root, 'aigame-changeset-preview-owned');
mkdirSync(scratch);
const outside = join(output, 'outside');
mkdirSync(outside);
writeFileSync(join(outside, 'keep.txt'), 'untouched');
// Recursive removal must unlink a nested junction, never traverse its target.
symlinkSync(
  outside,
  join(scratch, 'outside-link'),
  process.platform === 'win32' ? 'junction' : 'dir',
);
writeFileSync(join(scratch, 'partial.txt'), 'partial preview');
assert.deepEqual((await recoverComputeScratch(endpoint, temporary)).removed, [
  'aigame-changeset-preview-owned',
]);
assert.equal(existsSync(scratch), false);
assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'untouched');
writeFileSync(join(first.root, 'foreign.txt'), 'keep');
await assert.rejects(
  recoverComputeScratch(endpoint, temporary),
  /Unexpected content/u,
);
assert.equal(readFileSync(join(first.root, 'foreign.txt'), 'utf8'), 'keep');
const other = await recoverComputeScratch('other-endpoint', temporary);
writeFileSync(join(other.root, '.owner.json'), 'not this service');
await assert.rejects(
  recoverComputeScratch('other-endpoint', temporary),
  /ownership mismatch/u,
);
const linked = await recoverComputeScratch('linked-endpoint', temporary);
symlinkSync(
  outside,
  join(linked.root, 'aigame-changeset-preview-link'),
  process.platform === 'win32' ? 'junction' : 'dir',
);
await assert.rejects(
  recoverComputeScratch('linked-endpoint', temporary),
  /Unexpected content/u,
);
assert.equal(readFileSync(join(outside, 'keep.txt'), 'utf8'), 'untouched');

const wireEndpoint =
  process.platform === 'win32'
    ? `\\\\.\\pipe\\r9-startup-${randomUUID()}`
    : join(output, 'startup.sock');
const coordinator = new TaskCoordinator();
let initialized;
const began = new Promise((resolveBegan) => {
  initialized = resolveBegan;
});
let release;
const latch = new Promise((resolveLatch) => {
  release = resolveLatch;
});
const options = {
  endpoint: wireEndpoint,
  token: randomUUID(),
  coordinator,
  authorize() {},
  execute() {
    throw Error('No tasks expected');
  },
  error(error) {
    return { code: 'TEST_ERROR', message: error.message };
  },
};
const servicePromise = serveTasks({
  ...options,
  async initialize() {
    initialized();
    await latch;
  },
});
await began;
let accepted = false;
const connection = connectTaskClient(wireEndpoint, options.token).then(
  (client) => {
    accepted = true;
    return client;
  },
);
await delay(50);
assert.equal(
  accepted,
  false,
  'Clients must not pass handshake while recovery is pending',
);
let loserInitialized = false;
await assert.rejects(
  serveTasks({
    ...options,
    async initialize() {
      loserInitialized = true;
    },
  }),
  { code: 'EADDRINUSE' },
);
assert.equal(
  loserInitialized,
  false,
  'A losing starter must never clean the winning service scratch',
);
release();
const service = await servicePromise;
const client = await connection;
await client.ping();
client.close();
await service.close();
coordinator.close();
const failedCoordinator = new TaskCoordinator();
await assert.rejects(
  serveTasks({
    ...options,
    coordinator: failedCoordinator,
    async initialize() {
      throw Error('recovery refused');
    },
  }),
  /recovery refused/u,
);
const reopened = await serveTasks({
  ...options,
  coordinator: failedCoordinator,
});
await reopened.close();
failedCoordinator.close();
const files = [
  'studio/runtime-host/compute-scratch.ts',
  'studio/workspace/compute-service-host.ts',
  'studio/tasks/transport.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      interruptedOwnershipPublicationRecovered: true,
      removesOwnedOrphans: true,
      outsideJunctionTargetPreserved: true,
      unknownFilesPreserved: true,
      invalidOwnershipRejected: true,
      startupHandshakeHeld: true,
      losingStarterDoesNotRecover: true,
      topLevelJunctionRejected: true,
      failedRecoveryReleasesEndpoint: true,
      sources: Object.fromEntries(
        files.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
