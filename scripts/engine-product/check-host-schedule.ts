import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeHostScheduler } from '../../studio/runtime-host/native-host-scheduler.ts';
const failures: string[] = [];
let gate: Promise<void> | undefined;
let ticks = 0,
  active = 0,
  maxActive = 0,
  slow = false,
  overloaded = 0;
const scheduler = new NativeHostScheduler(
  resolve('target/debug/game-runtime.exe'),
  async () => {
    active++;
    maxActive = Math.max(maxActive, active);
    try {
      if (gate) await gate;
      if (slow) await delay(130);
      ticks++;
      return true;
    } finally {
      active--;
    }
  },
  (error) => failures.push(error.message),
  (debt) => {
    assert(debt > 100_000_000);
    overloaded++;
  },
);
async function until(test: () => boolean, label: string) {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await delay(10);
  }
  throw Error(
    `Timeout: ${label}; failures=${failures.join(',')}; ticks=${ticks}`,
  );
}
const checks: string[] = [];
let singleSessionMaxActive = 0;
try {
  await scheduler.start();
  await until(() => ticks >= 4, 'normal ticks');
  scheduler.stop();
  await delay(80);
  const paused = ticks;
  await delay(80);
  assert.equal(ticks, paused);
  assert.equal(maxActive, 1);
  assert.deepEqual(failures, []);
  checks.push('native-admission-normal-single-flight-pause');
  await scheduler.manual(1);
  await scheduler.start();
  await until(() => ticks > paused, 'resume');
  checks.push('manual-accounting-and-resume');
  slow = true;
  await until(() => overloaded === 1, 'overload');
  const held = ticks;
  await delay(80);
  assert.equal(ticks, held);
  await assert.rejects(scheduler.start(), /HOST_SCHEDULE_OVERLOAD_DEBT/);
  assert.deepEqual(failures, [], 'overload rejection must not fail the world');
  slow = false;
  await scheduler.manual(8);
  await scheduler.start();
  await until(() => ticks > held, 'drain-and-resume');
  checks.push('slow-tick-controlled-overload-manual-drain');
  await scheduler.close();
  assert.equal(scheduler.residency.childProcesses, 0);
  await delay(80);
  assert.equal(scheduler.residency.childProcesses, 0);
  assert.deepEqual(failures, []);
  checks.push('close-no-helper-resurrection');
  singleSessionMaxActive = maxActive;

  let release!: () => void;
  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await scheduler.start();
  await until(() => active === 1, 'in-flight world replacement');
  scheduler.reset();
  await scheduler.start();
  const beforeReset = ticks;
  gate = undefined;
  release();
  await until(() => ticks >= beforeReset + 3, 'reset then resume');
  checks.push('replacement-waits-for-in-flight-permit-before-new-epoch');
  await scheduler.close();
  await until(() => active === 0, 'retired callback');

  gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await scheduler.start();
  await until(() => active === 1, 'in-flight close');
  await scheduler.close();
  gate = undefined;
  const beforeReopen = ticks;
  await scheduler.start();
  await until(
    () => ticks >= beforeReopen + 2,
    'new child before old callback settles',
  );
  release();
  await until(
    () => ticks >= beforeReopen + 4,
    'old callback cannot stop new child',
  );
  await scheduler.close();
  assert.deepEqual(failures, []);
  checks.push('late-old-callback-cannot-corrupt-reopened-session');
} finally {
  await scheduler.close();
}
mkdirSync('artifacts/engine-product/N01', { recursive: true });
writeFileSync(
  'artifacts/engine-product/N01/native-host-port.json',
  JSON.stringify(
    {
      status: 'PASS',
      checks,
      ticks,
      maxActive,
      singleSessionMaxActive,
      crossSessionRetiringCallbackOverlap: maxActive > singleSessionMaxActive,
      overloaded,
      failures,
      qualification: 'NOT_RUN',
    },
    null,
    2,
  ) + '\n',
);
console.log({ status: 'PASS', checks, ticks, maxActive, overloaded });
