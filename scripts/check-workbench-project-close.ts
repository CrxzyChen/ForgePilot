/// <reference types="node" />
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ownWorkbenchRuntimeSubscription } from '../studio/electron/renderer/workbench-project-close.ts';
import { subscribeWorkbenchRuntimePort } from '../studio/electron/renderer/runtime-publication-port.ts';

const output = resolve(
  process.argv[2] ?? `artifacts/workbench-project-close-${Date.now()}`,
);
assert(!existsSync(output));
mkdirSync(output, { recursive: true });
const results: Array<{ name: string; status: string; error?: string }> = [];
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const listeners = new Set<(event: MessageEvent) => void>();
const opened: Array<{ id: string; root: string }> = [];
const order: string[] = [];
const errors: string[] = [];
const fixture = {
  aiGameStudio: {
    workspace: {
      openRuntimePublicationPort(id: string, root: string) {
        opened.push({ id, root });
        order.push(`subscribe:${root}`);
        return Promise.resolve({ ok: true });
      },
      closeRuntimePublicationPort(id: string) {
        order.push(`retire:${id}`);
        return Promise.resolve({ ok: true });
      },
    },
  },
  addEventListener(_kind: string, listener: (event: MessageEvent) => void) {
    listeners.add(listener);
  },
  removeEventListener(_kind: string, listener: (event: MessageEvent) => void) {
    listeners.delete(listener);
  },
};
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: fixture,
});
function closed(id: string, reason = 'RUNTIME_PORT_WORKSPACE_CLOSED') {
  const event = {
    source: fixture,
    data: { version: 'runtime-publication-port/1', kind: 'closed', id, reason },
    ports: [],
  } as unknown as MessageEvent;
  for (const listener of listeners) listener(event);
}
function owner(root = 'project:owned') {
  return ownWorkbenchRuntimeSubscription(() =>
    subscribeWorkbenchRuntimePort(
      root,
      () => {},
      (message) => errors.push(message),
    ),
  );
}
async function check(name: string, operation: () => Promise<void> | void) {
  errors.length = 0;
  order.length = 0;
  try {
    await operation();
    assert.equal(
      listeners.size,
      0,
      'Fixture must retire every actual subscription.',
    );
    results.push({ name, status: 'PASS' });
  } catch (error) {
    results.push({
      name,
      status: 'FAIL',
      error: error instanceof Error ? error.stack : String(error),
    });
    throw error;
  }
}
try {
  await check(
    'explicit-close-retires-real-subscription-before-host-abort',
    async () => {
      const current = owner();
      const id = opened.at(-1)!.id;
      try {
        await current.closeProject(async () => {
          assert(order.includes(`retire:${id}`));
          assert.equal(listeners.size, 0);
          closed(id);
        });
        closed(id);
        assert.deepEqual(errors, []);
      } finally {
        current.dispose();
      }
    },
  );
  await check('unexpected-workspace-abort-still-reports-original-error', () => {
    const current = owner();
    try {
      closed(opened.at(-1)!.id);
      assert.deepEqual(errors, ['RUNTIME_PORT_WORKSPACE_CLOSED']);
    } finally {
      current.dispose();
    }
  });
  await check(
    'failed-close-restores-fresh-subscription-and-old-id-remains-stale',
    async () => {
      const current = owner();
      const before = opened.length,
        oldId = opened.at(-1)!.id;
      const failure = Error('CLOSE_FAILED');
      try {
        await assert.rejects(
          current.closeProject(async () => {
            closed(oldId);
            throw failure;
          }),
          (error) => error === failure,
        );
        assert.equal(opened.length, before + 1);
        const nextId = opened.at(-1)!.id;
        assert.notEqual(nextId, oldId);
        assert.equal(opened.at(-1)!.root, 'project:owned');
        closed(oldId);
        assert.deepEqual(errors, []);
        closed(nextId);
        assert.deepEqual(errors, ['RUNTIME_PORT_WORKSPACE_CLOSED']);
      } finally {
        current.dispose();
      }
    },
  );
  await check(
    'retired-owner-does-not-resubscribe-after-late-close-failure',
    async () => {
      const old = owner('project:old');
      let rejectClose!: (error: Error) => void;
      const close = old.closeProject(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectClose = reject;
          }),
      );
      const rejected = assert.rejects(close, /CLOSE_FAILED/);
      await Promise.resolve();
      old.dispose();
      const next = owner('project:new'),
        before = opened.length;
      try {
        rejectClose(Error('CLOSE_FAILED'));
        await rejected;
        assert.equal(opened.length, before);
        assert.equal(listeners.size, 1);
        assert.equal(opened.at(-1)!.root, 'project:new');
        await assert.rejects(
          old.closeProject(async () => {
            throw Error('MUST_NOT_RUN');
          }),
          /WORKBENCH_RUNTIME_OWNER_RETIRED/,
        );
        assert.deepEqual(errors, []);
      } finally {
        next.dispose();
      }
    },
  );
  await check(
    'duplicate-close-is-single-flight-and-failed-attempt-can-retry',
    async () => {
      const current = owner();
      let rejectClose!: (error: Error) => void;
      let calls = 0;
      const action = () => {
        calls++;
        return new Promise<void>((_resolve, reject) => {
          rejectClose = reject;
        });
      };
      try {
        const first = current.closeProject(action),
          second = current.closeProject(action);
        assert.equal(first, second);
        const rejected = assert.rejects(first, /RETRY/);
        await Promise.resolve();
        assert.equal(calls, 1);
        rejectClose(Error('RETRY'));
        await rejected;
        await current.closeProject(async () => {
          calls++;
        });
        await current.closeProject(async () => {
          throw Error('MUST_NOT_REPEAT_SUCCESS');
        });
        assert.equal(calls, 2);
        assert.deepEqual(errors, []);
      } finally {
        current.dispose();
      }
    },
  );
  await check('both-workbench-close-actions-use-current-owner', () => {
    const source = readFileSync(
      'studio/electron/renderer/Workbench.tsx',
      'utf8',
    ).replaceAll('\r\n', '\n');
    assert(!source.includes('void onClose()'));
    assert.equal(
      (
        source.match(
          /subscribeWorkbenchRuntimePort\(initialWorkspace\.root/g,
        ) ?? []
      ).length,
      1,
    );
    assert(source.includes('owner.closeProject(onClose)'));
    assert(
      source.includes(
        'if (runtimeSubscription.current === owner) onError(String(reason))',
      ),
    );
    assert(source.includes('<button onClick={closeProject}>关闭项目</button>'));
    assert(
      source.includes(
        'setMainMenu(null);\n                      closeProject();',
      ),
    );
  });
} catch {
  process.exitCode = 1;
} finally {
  if (previousWindow)
    Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status:
          results.every((row) => row.status === 'PASS') && results.length === 6
            ? 'PASS'
            : 'FAIL',
        cases: results,
        actualCaseCount: results.length,
        scope:
          'Actual renderer subscription and close-owner logic using controlled browser/IPC endpoints. No Electron/native/GPU or gameplay execution.',
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      cases: results.map((row) => ({ name: row.name, status: row.status })),
      output,
    }),
  );
}
