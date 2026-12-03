import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'node:test';
import { CodexProcessManager } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';

const results = [];
for (const scenario of [
  'success',
  'read-only',
  'auto-review',
  'full-access',
  'wrong-permission',
  'resume-failure',
  'wrong-model',
  'account-changed',
  'ledger-changed',
  'busy-thread',
  'unknown-thread-status',
  'duplicate',
  'cancelled',
  'resume-once',
  'other-goal',
  'settings-changed',
  'connect-reopen',
  'conversation-changed',
] as const) {
  const root = temporaryFixture('p38-idle-resume');
  mkdirSync(join(root, '.aigame/local'), { recursive: true });
  writeFileSync(
    join(root, '.aigame/local/codex-session.json'),
    JSON.stringify({ threadId: 'fixture:goal' }),
  );
  let connected = 0;
  let closed = 0;
  let goal = {
    threadId: 'fixture:goal',
    objective: 'Original objective',
    status: 'paused',
    tokenBudget: 1000,
    tokensUsed: 123,
    timeUsedSeconds: 42,
    createdAt: 100,
    updatedAt: 100,
  };
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  mock.method(CodexAppServerClient.prototype, 'connect', async () => {
    connected++;
    if (scenario === 'connect-reopen' && connected === 2)
      throw new Error('fixture connection failed');
    return { userAgent: 'fixture' };
  });
  mock.method(CodexAppServerClient.prototype, 'close', async () => {
    closed++;
  });
  mock.method(
    CodexAppServerClient.prototype,
    'request',
    async (method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params: structuredClone(params) });
      if (method === 'account/read')
        return {
          account:
            scenario === 'account-changed' && connected > 1
              ? null
              : { type: 'apiKey' },
          requiresOpenaiAuth: false,
        };
      if (method === 'model/list')
        return {
          data: ['a', 'b'].map((name) => ({
            id: `fixture:${name}`,
            model: `fixture:${name}`,
            displayName: name,
            description: '',
            hidden: false,
            isDefault: name === 'a',
            defaultReasoningEffort: name === 'a' ? 'high' : 'low',
            supportedReasoningEfforts: [
              {
                reasoningEffort: name === 'a' ? 'high' : 'low',
                description: '',
              },
            ],
            inputModalities: ['text'],
          })),
          nextCursor: null,
        };
      if (method === 'thread/loaded/list')
        return {
          data:
            scenario === 'other-goal'
              ? ['fixture:goal', 'fixture:other']
              : ['fixture:goal'],
          nextCursor: null,
        };
      if (method === 'thread/read')
        return {
          thread: {
            status: {
              type:
                scenario === 'busy-thread'
                  ? 'active'
                  : scenario === 'unknown-thread-status'
                    ? 'unknown-fixture'
                    : 'idle',
            },
          },
        };
      if (method === 'thread/start')
        return {
          thread: { id: 'fixture:new-conversation' },
          model: 'fixture:b',
          modelProvider: 'openai',
          reasoningEffort: 'low',
        };
      if (method === 'thread/resume') {
        if (
          connected > 1 &&
          !(scenario === 'connect-reopen' && connected === 3)
        ) {
          assert.equal(goal.status, 'paused');
          assert.equal(
            (params.config as Record<string, unknown>).sandbox_mode,
            params.sandbox,
          );
          assert.equal(
            (params.config as Record<string, unknown>).approval_policy,
            params.approvalPolicy,
          );
          assert.equal(
            (params.config as Record<string, unknown>).approvals_reviewer,
            params.approvalsReviewer,
          );
          assert.equal(params.model, 'fixture:b');
          assert.equal(
            (params.config as Record<string, unknown>).model_reasoning_effort,
            'low',
          );
          assert.equal(
            params.approvalPolicy,
            scenario === 'full-access' ? 'never' : 'on-request',
          );
          assert.equal(
            params.sandbox,
            scenario === 'read-only'
              ? 'read-only'
              : scenario === 'full-access'
                ? 'danger-full-access'
                : 'workspace-write',
          );
          assert.equal(
            params.approvalsReviewer,
            scenario === 'auto-review' ? 'auto_review' : 'user',
          );
          if (
            scenario === 'resume-failure' ||
            (scenario === 'resume-once' && connected === 2)
          )
            throw new Error('fixture resume failed');
          if (scenario === 'duplicate')
            await assert.rejects(manager.setGoalStatus('active'), /正在执行/);
          if (scenario === 'cancelled') await manager.setGoalStatus('paused');
          if (scenario === 'settings-changed')
            manager.setIntegrationPreferences({ mcpEnabled: false });
          if (scenario === 'conversation-changed')
            await manager.createConversation();
        }
        return {
          thread: { id: 'fixture:goal' },
          approvalPolicy: params.approvalPolicy ?? 'on-request',
          approvalsReviewer: params.approvalsReviewer ?? 'user',
          sandbox: {
            type:
              scenario === 'wrong-permission' && connected > 1
                ? 'readOnly'
                : params.sandbox === 'read-only'
                  ? 'readOnly'
                  : params.sandbox === 'danger-full-access'
                    ? 'dangerFullAccess'
                    : 'workspaceWrite',
          },
          model:
            connected > 1 && scenario !== 'wrong-model'
              ? 'fixture:b'
              : 'fixture:a',
          modelProvider: 'openai',
          reasoningEffort:
            connected > 1 && scenario !== 'wrong-model' ? 'low' : 'high',
        };
      }
      if (method === 'thread/goal/get')
        return {
          goal:
            params.threadId === 'fixture:other'
              ? { ...goal, threadId: 'fixture:other', status: 'active' }
              : scenario === 'ledger-changed' && connected > 1
                ? { ...goal, tokensUsed: 0 }
                : goal,
        };
      if (method === 'thread/goal/set') {
        goal = { ...goal, ...params };
        return { goal };
      }
      if (method === 'turn/start')
        throw new Error('Resume must never start a paused warm-up turn');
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
    manager.setModel('fixture:b');
    if (scenario === 'read-only') manager.setPermission('read-only');
    if (scenario === 'auto-review' || scenario === 'full-access')
      await manager.setNativePermission(scenario);
    const begin = calls.length;
    if (scenario === 'connect-reopen') {
      await assert.rejects(
        manager.setGoalStatus('active'),
        /fixture connection failed/,
      );
      assert.match(manager.getState().error!, /关闭并重新打开项目/);
      await manager.start(root);
      assert.equal(manager.getState().goal?.tokensUsed, 123);
      manager.setModel('fixture:b');
    }
    if (scenario === 'resume-once') {
      await assert.rejects(
        manager.setGoalStatus('active'),
        /fixture resume failed/,
      );
      assert.equal(manager.getState().goal?.status, 'paused');
      assert.equal(manager.getState().goal?.tokensUsed, 123);
    }
    if (
      scenario === 'success' ||
      scenario === 'read-only' ||
      scenario === 'auto-review' ||
      scenario === 'full-access' ||
      scenario === 'duplicate' ||
      scenario === 'resume-once' ||
      scenario === 'connect-reopen'
    ) {
      await manager.setGoalStatus('active');
      assert.equal(manager.getState().goal?.status, 'active');
      assert.equal(manager.getState().goal?.tokensUsed, 123);
      assert.equal(manager.getState().goal?.timeUsedSeconds, 42);
      assert.equal(manager.getState().threadConfiguration?.model, 'fixture:b');
      assert.equal(
        closed,
        scenario === 'connect-reopen' ? 3 : scenario === 'resume-once' ? 2 : 1,
      );
    } else if (
      scenario === 'busy-thread' ||
      scenario === 'unknown-thread-status'
    ) {
      await assert.rejects(
        manager.setGoalStatus('active'),
        scenario === 'busy-thread'
          ? /fixture:goal.*active/
          : /fixture:goal.*unknown-fixture/,
      );
      assert.equal(closed, 0, 'Uncertain or active threads must not be killed');
    } else await assert.rejects(manager.setGoalStatus('active'));
    if (scenario === 'conversation-changed') {
      assert.equal(manager.getState().threadId, 'fixture:new-conversation');
      assert.equal(manager.getState().goal, null);
      assert.equal(manager.getState().error, null);
      assert.equal(
        JSON.parse(
          readFileSync(join(root, '.aigame/local/codex-session.json'), 'utf8'),
        ).threadId,
        'fixture:goal',
        'An empty new conversation must not replace the durable recovery pointer',
      );
    }
    const sent = calls.slice(begin);
    assert.equal(sent.filter((c) => c.method === 'turn/start').length, 0);
    assert.equal(
      sent.filter(
        (c) => c.method === 'thread/goal/set' && c.params.status === 'active',
      ).length,
      scenario === 'success' ||
        scenario === 'read-only' ||
        scenario === 'auto-review' ||
        scenario === 'full-access' ||
        scenario === 'duplicate' ||
        scenario === 'resume-once' ||
        scenario === 'connect-reopen'
        ? 1
        : 0,
    );
    assert.equal(goal.tokensUsed, 123);
    assert.equal(goal.tokenBudget, 1000);
    results.push({ scenario, passed: true });
  } finally {
    await manager.stop();
    mock.restoreAll();
  }
}
console.log(
  JSON.stringify({
    gate: 'P38 idle Goal reconnect before activation',
    results,
    liveAccount: false,
    providerCalls: 0,
  }),
);
