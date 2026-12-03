import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DocumentSession, DocumentSynchronization, type DocumentSynchronizationPorts } from '../studio/electron/renderer/features/documents/index.ts';

const tab = {
  path: 'demo.txt',
  title: 'demo.txt',
  kind: 'code' as const,
  pinned: false,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture(mode: 'off' | 'focus' | 'delay') {
  const session = new DocumentSession([tab]);
  session.installRead(tab.path, 0, { source: 'original', hash: 'base' });
  const timers = new Map<number, { callback: () => void; delay: number }>();
  let nextId = 0,
    saves = 0,
    subscriptions = 0,
    publications = 0;
  let blur: (() => void) | undefined;
  let external: (() => void) | undefined;
  const ports: DocumentSynchronizationPorts<number> = {
    snapshot: async () => 1,
    publishSnapshot: () => {
      publications++;
    },
    readText: async () => ({ source: 'external', hash: 'external' }),
    saveAll: async () => {
      saves++;
    },
    onError: (error) => {
      throw error;
    },
    onExternalChange: (listener) => {
      external = listener;
      subscriptions++;
      return () => {
        external = undefined;
        subscriptions--;
      };
    },
    onBlur: (listener) => {
      blur = listener;
      subscriptions++;
      return () => {
        blur = undefined;
        subscriptions--;
      };
    },
    setTimer: (callback, delay) => {
      timers.set(++nextId, { callback, delay });
      return nextId;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
  };
  const synchronization = new DocumentSynchronization(session, mode, ports);
  return {
    session,
    synchronization,
    ports,
    timers,
    edit: (source: string) =>
      session.updateBuffers((current) => ({
        ...current,
        [tab.path]: { ...current[tab.path]!, source },
      })),
    blur: () => blur?.(),
    external: () => external?.(),
    counts: () => ({ saves, subscriptions, publications }),
    fire: (delay: number) => {
      const entry = [...timers].find(([, timer]) => timer.delay === delay);
      assert(entry, `No ${delay}ms timer`);
      timers.delete(entry[0]);
      entry[1].callback();
    },
  };
}
{
  const f = fixture('delay');
  f.edit('first');
  const first = [...f.timers.keys()];
  f.edit('second');
  assert.equal(
    [...f.timers.values()].filter((timer) => timer.delay === 1000).length,
    1,
  );
  assert(first.some((id) => !f.timers.has(id)));
  const before = [...f.timers.keys()];
  f.session.activateDocument(null);
  assert.deepEqual(
    [...f.timers.keys()],
    before,
    'Tab selection must not postpone autosave',
  );
  f.fire(1000);
  assert.equal(f.counts().saves, 1);
  f.edit('third');
  f.synchronization.dispose();
  assert.equal(f.timers.size, 0);
  assert.equal(f.counts().subscriptions, 0);
}
{
  const f = fixture('focus');
  f.blur();
  assert.equal(f.counts().saves, 1);
  f.synchronization.dispose();
  f.blur();
  f.external();
  assert.deepEqual(f.counts(), { saves: 1, subscriptions: 0, publications: 0 });
}
{
  const f = fixture('off');
  const read = deferred<number>();
  f.ports.snapshot = () => read.promise;
  const pending = f.synchronization.refresh();
  f.synchronization.dispose();
  read.resolve(1);
  await pending;
  assert.equal(
    f.counts().publications,
    0,
    'Unmounted snapshot must not publish',
  );
}
{
  const f = fixture('off');
  const read = deferred<{ source: string; hash: string }>();
  f.ports.readText = () => read.promise;
  const pending = f.synchronization.refresh();
  await Promise.resolve();
  f.session.close([tab.path], () => true);
  f.session.updateDocuments([tab]);
  f.session.installRead(tab.path, f.session.generation(tab.path), {
    source: 'reopened',
    hash: 'reopened',
  });
  read.resolve({ source: 'late', hash: 'late' });
  await pending;
  assert.equal(f.session.getSnapshot().buffers[tab.path]!.source, 'reopened');
  f.synchronization.dispose();
}
{
  const f = fixture('off');
  const read = deferred<number>();
  let calls = 0;
  f.ports.snapshot = async () => {
    calls++;
    return calls === 1 ? read.promise : 2;
  };
  const pending = f.synchronization.refresh();
  f.external();
  f.external();
  f.external();
  assert.equal(calls, 1);
  read.resolve(1);
  await pending;
  assert.equal(
    calls,
    2,
    'Burst coalesces to one follow-up, without losing the final change',
  );
  assert.equal(f.counts().publications, 2);
  f.synchronization.dispose();
}
const output = mkdtempSync(resolve('artifacts/r9-document-synchronization-'));
const paths = [
  'scripts/check-r9-document-synchronization.ts',
  'studio/electron/renderer/features/documents/document-synchronization.ts',
  'studio/electron/renderer/features/documents/use-document-synchronization.ts',
  'studio/electron/renderer/Workbench.tsx',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      groups: 5,
      sources: Object.fromEntries(
        paths.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, groups: 5, output }));
