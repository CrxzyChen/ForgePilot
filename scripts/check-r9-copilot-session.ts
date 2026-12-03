import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { CopilotSession } from '../studio/electron/renderer/features/copilot/index.ts';
import { assertCopilotConversationBinding } from '../studio/electron/copilot-conversation-binding.ts';
import type { CodexStudioState } from '../studio/electron/codex-process-manager.ts';
import type { StudioDesktopApi } from '../studio/electron/contracts.ts';

const root = resolve('artifacts/copilot-session-project');
const state = (threadId = 'thread-one', projectRoot = root) =>
  ({ projectRoot, threadId, goal: null }) as CodexStudioState;
const ok = <T>(value: T) => ({ ok: true as const, value });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function fixture() {
  let current = state();
  const listeners = new Set<(value: CodexStudioState) => void>();
  const submissions: Parameters<StudioDesktopApi['codex']['startTurn']>[] = [];
  const ports: ConstructorParameters<typeof CopilotSession>[1] = {
    login: async () => ok(state()),
    logout: async () => ok(state()),
    loadOlderHistory: async () => ok(state()),
    retryTurn: async () => ok(state()),
    createConversation: async () => ok(state()),
    selectConversation: async () => ok(state()),
    stopGoal: async () => ok(state()),
    clearGoal: async () => ok(state()),
    interruptTurn: async () => ok(state()),
    setGoalStatus: async () => ok(state()),
    decideApproval: async () => ok(state()),
    getState: async () => ok(current),
    onState: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    startTurn: async (...args) => {
      submissions.push(args);
      return ok(current);
    },
  };
  const session = new CopilotSession(root, ports);
  const disconnect = session.connect();
  await Promise.resolve();
  await Promise.resolve();
  return {
    session,
    disconnect,
    ports,
    submissions,
    listeners,
    emit: (value: CodexStudioState) => {
      current = value;
      for (const listener of listeners) listener(value);
    },
  };
}
{
  const f = await fixture();
  f.session.setPrompt('submitted');
  f.session.setMode('goal');
  f.session.setAttachments(['first.PNG', 'reference.txt']);
  const context = deferred<string>();
  const pending = f.session.send(() => context.promise, 10000);
  assert.equal(await f.session.send(async () => 'duplicate', 0), false);
  f.session.setPrompt('new draft');
  context.resolve('\ncontext');
  assert.equal(await pending, true);
  assert.deepEqual(f.submissions[0], [
    'goal',
    'submitted\ncontext',
    [
      { path: 'first.PNG', kind: 'image' },
      { path: 'reference.txt', kind: 'reference' },
    ],
    10000,
    { projectRoot: root, threadId: 'thread-one' },
  ]);
  assert.equal(f.session.getSnapshot().copilotPrompt, 'new draft');
  assert.equal(f.session.getSnapshot().sending, false);
  f.disconnect();
}
{
  const f = await fixture();
  f.session.setPrompt('keep after switch');
  const context = deferred<string>();
  const pending = f.session.send(() => context.promise, 0);
  f.emit(state('thread-two'));
  context.resolve(' context');
  await assert.rejects(pending, /项目或对话已变化/);
  assert.equal(f.submissions.length, 0);
  assert.equal(f.session.getSnapshot().copilotPrompt, 'keep after switch');
  f.disconnect();
}
{
  const f = await fixture();
  f.session.setPrompt('never send after unmount');
  const context = deferred<string>();
  const pending = f.session.send(() => context.promise, 0);
  f.disconnect();
  assert.equal(f.listeners.size, 0);
  const before = f.session.getSnapshot();
  context.resolve(' context');
  assert.equal(await pending, false);
  assert.equal(f.submissions.length, 0);
  assert.equal(f.session.getSnapshot(), before);
  const cleanup = f.session.connect();
  await Promise.resolve();
  assert.equal(f.session.getSnapshot().sending, false);
  cleanup();
}
{
  const f = await fixture();
  f.emit(state('other', resolve('artifacts/another-project')));
  assert.equal(f.session.getSnapshot().codex?.threadId, 'thread-one');
  f.session.setPrompt('wrong project');
  await assert.rejects(
    f.session.send(async () => 'context', 0),
    /项目或对话已变化/,
  );
  assert.equal(f.submissions.length, 0);
  f.disconnect();
}
{
  const first = deferred<ReturnType<typeof ok<CodexStudioState>>>();
  let listener!: (value: CodexStudioState) => void;
  const session = new CopilotSession(root, {
    login: async () => ok(state()),
    logout: async () => ok(state()),
    loadOlderHistory: async () => ok(state()),
    retryTurn: async () => ok(state()),
    createConversation: async () => ok(state()),
    selectConversation: async () => ok(state()),
    stopGoal: async () => ok(state()),
    clearGoal: async () => ok(state()),
    interruptTurn: async () => ok(state()),
    setGoalStatus: async () => ok(state()),
    decideApproval: async () => ok(state()),
    getState: () => first.promise,
    onState: (value) => {
      listener = value;
      return () => {};
    },
    startTurn: async () => ok(state()),
  });
  const cleanup = session.connect();
  listener(state('newer-event'));
  first.resolve(ok(state('older-get-state')));
  await first.promise;
  await Promise.resolve();
  assert.equal(session.getSnapshot().codex?.threadId, 'newer-event');
  cleanup();
}
{
  const f = await fixture();
  f.session.setPrompt('send failure keeps draft');
  f.ports.startTurn = async () => ({
    ok: false,
    error: { code: 'TEST_OFFLINE', message: 'offline' },
  });
  await assert.rejects(
    f.session.send(async () => 'context', 0),
    /TEST_OFFLINE/,
  );
  assert.equal(
    f.session.getSnapshot().copilotPrompt,
    'send failure keeps draft',
  );
  assert.match(f.session.getSnapshot().copilotSendError!, /offline/);
  f.disconnect();
}
{
  const binding = { projectRoot: root, threadId: 'thread-one' };
  assertCopilotConversationBinding(binding, root, state());
  for (const [value, active, host] of [
    [undefined, root, state()],
    [binding, null, state()],
    [binding, root, state('thread-two')],
    [binding, root, state('thread-one', resolve('artifacts/another-project'))],
    [{ projectRoot: root, threadId: '' }, root, state()],
  ] as const) {
    assert.throws(
      () => assertCopilotConversationBinding(value, active, host),
      (error) =>
        (error as { code?: string }).code === 'CODEX_CONVERSATION_STALE',
    );
  }
}
{
  const f = await fixture();
  const calls: unknown[][] = [];
  f.ports.stopGoal = async (...args) => {
    calls.push(['stop', ...args]);
    return ok(state());
  };
  f.ports.decideApproval = async (...args) => {
    calls.push(['approval', ...args]);
    return ok(state());
  };
  const oldActions = f.session.actionsFor('thread-one');
  assert.equal((await oldActions.stopGoal()).ok, true);
  assert.deepEqual(calls[0], [
    'stop',
    { projectRoot: root, threadId: 'thread-one' },
  ]);
  f.emit(state('thread-two'));
  assert.equal(
    (await oldActions.decideApproval('same-id', 'accept')).ok,
    false,
  );
  assert.equal(
    calls.length,
    1,
    'An old approval handler must not use the newly selected thread',
  );
  const currentActions = f.session.actionsFor('thread-two');
  assert.equal(
    (await currentActions.decideApproval('same-id', 'decline')).ok,
    true,
  );
  assert.deepEqual(calls[1], [
    'approval',
    'same-id',
    'decline',
    { projectRoot: root, threadId: 'thread-two' },
  ]);
  f.disconnect();
  assert.equal((await currentActions.stopGoal()).ok, false);
  assert.equal(calls.length, 2);
}
const paths = [
  'scripts/check-r9-copilot-session.ts',
  'studio/electron/renderer/features/copilot/copilot-session.ts',
  'studio/electron/renderer/features/copilot/use-copilot-session.ts',
  'studio/electron/renderer/features/copilot/CopilotPanel.tsx',
  'studio/electron/renderer/features/copilot/panel-entry.ts',
  'studio/electron/renderer/Workbench.tsx',
  'studio/electron/renderer/App.tsx',
  'studio/electron/copilot-conversation-binding.ts',
  'studio/electron/main.ts',
  'studio/electron/contracts.ts',
  'studio/electron/preload.ts',
];
const output = mkdtempSync(resolve('artifacts/r9-copilot-session-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      groups: 8,
      scope:
        'P57-02 partial: state, panel and bound actions; authenticated UI and attachment ownership pending',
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
console.log(JSON.stringify({ passed: true, groups: 8, output }));
