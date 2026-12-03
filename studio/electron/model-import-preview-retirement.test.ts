import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ModelImportPreviewRequests } from './model-import-preview-requests.ts';

void test('workspace retirement awaits asynchronous domain cleanup and closes admission', async () => {
  const requests = new ModelImportPreviewRequests(),
    owner = {};
  let release!: () => void,
    aborted = false,
    retired = false;
  const work = requests.prepareChange(
    owner,
    'retirement',
    () => true,
    async (signal) => {
      await new Promise<void>((resolve) => {
        release = resolve;
        signal.addEventListener('abort', () => {
          aborted = true;
        });
      });
      return 'late-result';
    },
  );
  const rejected = assert.rejects(work);
  const retirement = requests.retire(owner).then(() => {
    retired = true;
  });
  await Promise.resolve();
  assert(aborted);
  assert(!retired);
  await assert.rejects(
    requests.prepareChange(
      owner,
      'after-retirement',
      () => true,
      async () => 'invalid',
    ),
  );
  release();
  await rejected;
  await retirement;
  assert(retired);
  await requests.retire(owner);
});
void test('retirement cancels only its owner and releases admission for a new workspace', async () => {
  const requests = new ModelImportPreviewRequests(),
    a = {},
    b = {};
  let completeB!: () => void,
    bAborted = false;
  const first = requests.prepareChange(
    a,
    'a',
    () => true,
    (signal) =>
      new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve()),
      ),
  );
  const rejected = assert.rejects(first);
  const second = requests.prepareChange(
    b,
    'b',
    () => true,
    (signal) =>
      new Promise<string>((resolve) => {
        completeB = () => resolve('b');
        signal.addEventListener('abort', () => {
          bAborted = true;
        });
      }),
  );
  await requests.retire(a);
  await rejected;
  assert(!bAborted);
  completeB();
  assert.equal(await second, 'b');
  assert.equal(
    await requests.prepareChange(
      {},
      'new',
      () => true,
      async () => 'new',
    ),
    'new',
  );
});

void test('bounded preparation waits for actual cleanup, preserves strict admission and times out without starting', async () => {
  const requests = new ModelImportPreviewRequests(),
    owner = {};
  let releaseA!: () => void,
    releaseB!: () => void,
    started = false;
  const a = requests.prepareChange(
    owner,
    'busy_a',
    () => true,
    () =>
      new Promise<void>((r) => {
        releaseA = r;
      }),
  );
  const b = requests.prepareChange(
    owner,
    'busy_b',
    () => true,
    () =>
      new Promise<void>((r) => {
        releaseB = r;
      }),
  );
  const rejectedA = assert.rejects(a);
  try {
    await assert.rejects(
      requests.prepareChange(
        owner,
        'strict',
        () => true,
        async () => {},
      ),
      /Two preview requests/,
    );
    const waiting = requests.prepareChange(
      owner,
      'waiting',
      () => true,
      async () => {
        started = true;
        return 'ready';
      },
      1000,
    );
    requests.cancel(owner, 'busy_a');
    await Promise.resolve();
    assert(!started);
    releaseA();
    await rejectedA;
    assert.equal(await waiting, 'ready');
    assert(started);
    let releaseC!: () => void;
    const c = requests.prepareChange(
      owner,
      'busy_c',
      () => true,
      () =>
        new Promise<void>((r) => {
          releaseC = r;
        }),
    );
    try {
      await assert.rejects(
        requests.prepareChange(
          owner,
          'timeout',
          () => true,
          async () => assert.fail('must not start'),
          1,
        ),
        /admission timed out/,
      );
    } finally {
      releaseC();
      await c;
    }
    await assert.rejects(
      requests.prepareChange(
        owner,
        'bad_deadline',
        () => true,
        async () => {},
        45001,
      ),
      /deadline/,
    );
  } finally {
    releaseA();
    releaseB();
    await Promise.allSettled([a, b]);
    await requests.retire(owner);
  }
});
void test('waiting preparation is cancellable and queue capacity remains sixteen', async () => {
  const requests = new ModelImportPreviewRequests(),
    owner = {};
  const releases: (() => void)[] = [];
  const active = ['a', 'b'].map((id) =>
    requests.prepareChange(
      owner,
      id,
      () => true,
      () => new Promise<void>((r) => releases.push(r)),
    ),
  );
  const pending = Array.from({ length: 14 }, (_, i) =>
    requests.prepareChange(
      owner,
      'queued_' + i,
      () => true,
      async () => assert.fail('cancelled work cannot start'),
      1000,
    ),
  );
  const rejected = pending.map((p) => assert.rejects(p, /cancelled/));
  try {
    await assert.rejects(
      requests.prepareChange(
        owner,
        'overflow',
        () => true,
        async () => {},
        1000,
      ),
      /queue is full/,
    );
    for (let i = 0; i < 14; i++) assert(requests.cancel(owner, 'queued_' + i));
    await Promise.all(rejected);
  } finally {
    for (const release of releases) release();
    await Promise.allSettled(active);
    await requests.retire(owner);
  }
});
