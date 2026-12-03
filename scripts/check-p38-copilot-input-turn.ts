import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'node:test';
import { CodexProcessManager } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';
import type { TurnStartParams } from '../generated/codex-app-server/v2/TurnStartParams.ts';

const root = temporaryFixture('p38-input-turn');
mkdirSync(join(root, '.aigame', 'local'), { recursive: true });
writeFileSync(
  join(root, '.aigame', 'local', 'codex-session.json'),
  JSON.stringify({ threadId: 'fixture:input-thread' }),
);
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
  'base64',
);
writeFileSync(join(root, 'image.png'), png);
let events!: CodexAppServerClient['events'];
let goalWrites = 0;
let historyReads = 0;
const requests: TurnStartParams[] = [];
const threadRequests: Array<{
  method: string;
  params: Record<string, unknown>;
}> = [];
mock.method(
  CodexAppServerClient.prototype,
  'connect',
  async function (this: CodexAppServerClient) {
    events = this.events;
    return { userAgent: 'input-fixture' };
  },
);
mock.method(
  CodexAppServerClient.prototype,
  'request',
  async (method: string, params: Record<string, unknown> = {}) => {
    if (method === 'thread/turns/list') historyReads++;
    if (method === 'account/read')
      return { account: { type: 'apiKey' }, requiresOpenaiAuth: false };
    if (method === 'model/list')
      return {
        data: ['vision', 'text', 'no-effort'].map((name) => ({
          id: `fixture:${name}`,
          model: `fixture:${name}`,
          displayName: name,
          description: 'fixture',
          hidden: false,
          defaultReasoningEffort: 'medium',
          supportedReasoningEfforts:
            name === 'no-effort'
              ? []
              : [{ reasoningEffort: 'medium', description: 'fixture' }],
          inputModalities: name === 'vision' ? ['text', 'image'] : ['text'],
          isDefault: name === 'vision',
        })),
        nextCursor: null,
      };
    if (method === 'thread/resume' || method === 'thread/start') {
      threadRequests.push({ method, params: structuredClone(params) });
      return {
        thread: { id: 'fixture:input-thread' },
        model: 'fixture:vision',
        modelProvider: 'openai',
        reasoningEffort: 'medium',
      };
    }
    if (method === 'thread/goal/set') {
      goalWrites++;
      return { goal: { objective: params.objective, status: 'active' } };
    }
    if (method === 'turn/start') {
      requests.push(structuredClone(params) as unknown as TurnStartParams);
      const turn = {
        id: `fixture:turn-${requests.length}`,
        status: 'inProgress',
      };
      events.emit('notification', {
        method: 'turn/started',
        params: { threadId: params.threadId, turn },
      });
      return { turn };
    }
    return { data: [], nextCursor: null };
  },
);
const manager = new CodexProcessManager({
  applicationRoot: root,
  resolveLaunch: () => ({
    command: process.execPath,
    prefixArguments: [],
    env: process.env,
    packageRoot: root,
    toolchainBin: root,
    version: 'fixture',
  }),
});
try {
  await manager.start(root);
  manager.setModel('fixture:text');
  await assert.rejects(
    manager.startTurn(
      'goal',
      'Inspect image',
      [{ kind: 'image', path: 'image.png' }],
      1000,
    ),
    /不支持 image/,
  );
  assert.equal(goalWrites, 0);
  assert.equal(requests.length, 0);
  manager.setModel('fixture:vision');
  await manager.startTurn('ask', 'Inspect image', [
    { kind: 'image', path: 'image.png' },
  ]);
  assert.equal(requests[0]!.model, 'fixture:vision');
  assert.equal(requests[0]!.effort, 'medium');
  assert.ok(requests[0]!.input[1]!.type === 'image');
  assert.equal(
    requests[0]!.input[1]!.url,
    `data:image/png;base64,${png.toString('base64')}`,
  );
  assert.ok(
    !JSON.stringify(manager.getState()).includes(png.toString('base64')),
    'image bytes never broadcast to renderer state',
  );
  writeFileSync(join(root, 'image.png'), 'changed');
  manager.setModel('fixture:text');
  events.emit('notification', {
    method: 'turn/completed',
    params: {
      threadId: 'fixture:input-thread',
      turn: { id: 'fixture:turn-1', status: 'completed' },
    },
  });
  await manager.retryTurn();
  assert.deepEqual(requests[1]!.input, requests[0]!.input);
  assert.equal(requests[1]!.model, 'fixture:vision');
  assert.equal(
    manager.getState().model,
    'fixture:text',
    'next-turn choice unchanged by retry',
  );
  events.emit('notification', {
    method: 'turn/completed',
    params: {
      threadId: 'fixture:input-thread',
      turn: { id: 'fixture:turn-2', status: 'completed' },
    },
  });
  manager.setModel('fixture:no-effort');
  assert.equal(manager.getState().reasoningEffort, '');
  assert.throws(() => manager.setReasoningEffort('medium'), /不支持/);
  assert.equal(manager.getState().reasoningEffort, '');
  assert.equal(requests.length, 2, 'invalid effort never dispatches a turn');
  await manager.startTurn('ask', 'Text only');
  assert.equal(requests[2]!.model, 'fixture:no-effort');
  assert.equal(requests[2]!.effort, null, 'no adjustable effort sends null');
  manager.setModel('fixture:vision');
  assert.equal(manager.getState().reasoningEffort, 'medium');
  assert.equal(
    requests[2]!.effort,
    null,
    'next selection cannot mutate sent turn',
  );
  console.log(
    'Verifying explicit Plan, Agent and Goal dispatch with the selected model/effort.',
  );
  for (const mode of ['plan', 'agent', 'goal'] as const) {
    events.emit('notification', {
      method: 'turn/completed',
      params: {
        threadId: 'fixture:input-thread',
        turn: { id: manager.getState().activeTurn!.id, status: 'completed' },
      },
    });
    await manager.startTurn(mode, 'Mode parameter fixture');
    const sent = requests.at(-1)!;
    assert.equal(sent.model, 'fixture:vision');
    assert.equal(sent.effort, 'medium');
    assert.equal(manager.getState().activeTurn?.mode, mode);
    assert.equal(
      (sent.sandboxPolicy as { type: string }).type,
      'workspaceWrite',
    );
    assert.equal(sent.approvalPolicy, 'on-request');
    if (mode === 'agent' || mode === 'goal') {
      const instruction = sent.input.find((item) => item.type === 'text');
      assert.ok(instruction?.type === 'text');
      assert.ok(instruction.text.includes('current Codex permissions'));
      assert.ok(
        instruction.text.includes('do not request duplicate human approval') &&
          instruction.text.includes('continue by calling change.apply') &&
          instruction.text.includes(
            'If the user requested only a preview, stop after previewing.',
          ),
      );
      assert.ok(
        instruction.text.includes(
          'Codex handles any required approval for that tool call',
        ),
      );
      assert.ok(
        instruction.text.includes('Never grant or expand your own permissions'),
      );
      assert.ok(!instruction.text.includes('human-approved ChangeSet'));
    }
  }
  console.log(
    'PASS P38 actual manager request input, pre-Goal rejection, private image snapshot, retry/model isolation and null-effort dispatch (fixture, not live account).',
  );
  manager.setPermission('read-only');
  for (const mode of ['ask', 'plan', 'agent', 'goal'] as const) {
    events.emit('notification', {
      method: 'turn/completed',
      params: {
        threadId: 'fixture:input-thread',
        turn: { id: manager.getState().activeTurn!.id, status: 'completed' },
      },
    });
    await manager.startTurn(mode, 'Read-only permission fixture');
    const sent = requests.at(-1)!;
    assert.deepEqual(sent.sandboxPolicy, {
      type: 'readOnly',
      networkAccess: false,
    });
    assert.equal(sent.approvalPolicy, 'on-request');
  }
  console.log(
    'PASS read-only permission is enforced in actual Ask/Plan/Agent/Goal requests.',
  );
  await manager.start(root);
  assert.equal(manager.getState().permission, 'on-request');
  assert.equal(threadRequests.at(-1)?.params.approvalPolicy, undefined);
  assert.equal(threadRequests.at(-1)?.params.sandbox, undefined);
  await manager.createConversation();
  assert.equal(threadRequests.at(-1)?.params.approvalPolicy, 'on-request');
  assert.equal(threadRequests.at(-1)?.params.approvalsReviewer, 'user');
  console.log(
    'PASS reconnect reads native state without Studio project policy overrides.',
  );
  await manager.stop();
  const fresh = join(root, 'fresh-project');
  mkdirSync(fresh);
  const beforeFresh = historyReads;
  await manager.start(fresh);
  assert.equal(
    historyReads,
    beforeFresh,
    'A new, unmaterialized thread has no history to hydrate.',
  );
  assert.equal(manager.getState().error, null);
  assert.deepEqual(manager.getState().transcript, []);
  console.log(
    'PASS fresh project thread starts without premature history hydration.',
  );
} finally {
  await manager.stop();
  mock.restoreAll();
}
