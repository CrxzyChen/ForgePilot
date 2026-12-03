import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mock } from 'node:test';
import { CodexProcessManager } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';

const results = [];
for (const scenario of [
  'success',
  'turn-failed',
  'activation-failed',
  'duplicate',
  'selection-changed',
  'paused-during-submit',
  'replaced-goal',
  'connection-closed',
] as const) {
  const root = mkdtempSync(join(resolve('artifacts'), 'p38-goal-resume-'));
  mkdirSync(join(root, '.aigame/local'), { recursive: true });
  writeFileSync(
    join(root, '.aigame/local/codex-session.json'),
    JSON.stringify({ threadId: 'fixture:goal' }),
  );
  let goal = {
    threadId: 'fixture:goal',
    objective: 'Original objective',
    status: 'paused',
    tokenBudget: 1000,
    tokensUsed: 12,
    timeUsedSeconds: 1,
    createdAt: 100,
    updatedAt: 100,
  };
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  let duringTurn: (() => Promise<void>) | undefined;
  mock.method(CodexAppServerClient.prototype, 'connect', async () => ({
    userAgent: 'fixture',
  }));
  mock.method(
    CodexAppServerClient.prototype,
    'request',
    async (method: string, params: Record<string, unknown> = {}) => {
      calls.push({ method, params: structuredClone(params) });
      if (method === 'account/read')
        return { account: { type: 'apiKey' }, requiresOpenaiAuth: false };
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
      if (method === 'thread/resume')
        return {
          thread: { id: 'fixture:goal' },
          model: 'fixture:a',
          modelProvider: 'openai',
          reasoningEffort: 'high',
        };
      if (method === 'thread/goal/get') return { goal };
      if (method === 'thread/goal/set') {
        if (scenario === 'activation-failed' && params.status === 'active')
          throw new Error('fixture activation failed');
        goal = { ...goal, ...params };
        return { goal };
      }
      if (method === 'turn/start') {
        assert.equal(
          goal.status,
          'paused',
          'Goal cannot auto-run before configuration-bearing turn',
        );
        if (scenario === 'turn-failed') throw new Error('fixture turn failed');
        await duringTurn?.();
        return { turn: { id: 'fixture:turn', status: 'inProgress' } };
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
    manager.setModel('fixture:b');
    duringTurn = async () => {
      if (scenario === 'duplicate')
        await assert.rejects(manager.setGoalStatus('active'), /正在执行/);
      if (scenario === 'selection-changed')
        assert.throws(() => manager.setModel('fixture:a'), /Goal.*正在提交/);
      if (scenario === 'paused-during-submit')
        await manager.setGoalStatus('paused');
      if (scenario === 'replaced-goal')
        await manager.setGoal('Replacement objective');
      if (scenario === 'connection-closed') await manager.stop();
    };
    const begin = calls.length;
    const resume = manager.setGoalStatus('active');
    if (
      [
        'turn-failed',
        'activation-failed',
        'paused-during-submit',
        'replaced-goal',
        'connection-closed',
      ].includes(scenario)
    ) {
      await assert.rejects(resume);
    } else {
      await resume;
      assert.equal(manager.getState().goal?.status, 'active');
      assert.equal(manager.getState().goal?.tokensUsed, 12);
      assert.equal(manager.getState().goal?.tokenBudget, 1000);
      const before = calls.length;
      assert.throws(() => manager.setModel('fixture:a'), /Goal 正在执行/);
      assert.throws(() => manager.setReasoningEffort('high'), /Goal 正在执行/);
      assert.equal(
        calls.length,
        before,
        'selection must not pause or mutate Goal',
      );
      assert.equal(manager.getState().model, 'fixture:b');
    }
    const sent = calls.slice(begin);
    const turns = sent.filter((call) => call.method === 'turn/start');
    assert.equal(turns.length, 1);
    assert.equal(turns[0]!.params.model, 'fixture:b');
    assert.equal(turns[0]!.params.effort, 'low');
    assert.equal(turns[0]!.params.approvalPolicy, 'on-request');
    assert.equal(
      (turns[0]!.params.sandboxPolicy as { networkAccess: boolean })
        .networkAccess,
      false,
    );
    const activations = sent.filter(
      (call) =>
        call.method === 'thread/goal/set' &&
        call.params.status === 'active' &&
        !call.params.objective,
    );
    assert.equal(
      activations.length,
      [
        'turn-failed',
        'paused-during-submit',
        'replaced-goal',
        'connection-closed',
      ].includes(scenario)
        ? 0
        : 1,
    );
    if (scenario === 'selection-changed')
      assert.equal(manager.getState().model, 'fixture:b');
    if (scenario === 'activation-failed')
      assert.equal(manager.getState().goal?.status, 'paused');
    results.push({ scenario, passed: true });
  } finally {
    await manager.stop();
    mock.restoreAll();
  }
}
console.log(
  JSON.stringify({
    gate: 'P38 paused Goal selected turn before activation',
    results,
    liveAccount: false,
  }),
);
