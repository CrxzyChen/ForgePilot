import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';
import { mock } from 'node:test';
import { CodexProcessManager } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';
import { writeCopilotThreadPreference } from '../studio/electron/copilot-thread-preferences.ts';

const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};
async function boundedWait(promise: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('refresh test timed out')),
          3000,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
const root = temporaryFixture('p38-resume-isolation');
try {
  for (const scenario of [
    'failed-resume',
    'late-resume',
    'late-account',
    'restored',
    'restored-preference',
    'non-openai',
    'refresh-existing',
    'refresh-logout',
  ] as const) {
    const project = join(root, scenario);
    mkdirSync(join(project, '.aigame', 'local'), { recursive: true });
    const session = join(project, '.aigame', 'local', 'codex-session.json');
    const original = JSON.stringify({ threadId: 'fixture:original' });
    writeFileSync(session, original);
    if (scenario === 'restored-preference')
      writeCopilotThreadPreference(
        project,
        {
          threadId: 'fixture:original',
          model: 'fixture:restored',
          reasoningEffort: 'high',
          modelProvider: 'openai',
          source: 'thread/resume',
        },
        'fixture:preferred',
        'low',
      );
    let starts = 0;
    let resumes = 0;
    const entered = deferred();
    const completion = deferred();
    let clientEvents!: CodexAppServerClient['events'];
    mock.method(
      CodexAppServerClient.prototype,
      'connect',
      async function (this: CodexAppServerClient) {
        clientEvents = this.events;
        return { userAgent: 'isolation-fixture' };
      },
    );
    mock.method(
      CodexAppServerClient.prototype,
      'request',
      async (method: string, params?: Record<string, unknown>) => {
        if (method === 'account/read') {
          if (scenario === 'late-account') {
            entered.release();
            await completion.promise;
          }
          return { account: { type: 'apiKey' }, requiresOpenaiAuth: false };
        }
        if (method === 'model/list')
          return {
            data: scenario.startsWith('refresh-')
              ? [
                  {
                    id: 'fixture:restored',
                    model: 'fixture:restored',
                    displayName: 'Restored fixture',
                    description: 'Restored model protocol fixture',
                    hidden: false,
                    defaultReasoningEffort: 'high',
                    supportedReasoningEfforts: [
                      { reasoningEffort: 'high', description: 'fixture' },
                    ],
                    isDefault: true,
                  },
                ]
              : [],
            nextCursor: null,
          };
        if (method === 'thread/resume') {
          resumes++;
          assert.equal(
            params?.model,
            null,
            'resume does not override stored model',
          );
          if (scenario === 'failed-resume')
            throw new Error('fixture required MCP unavailable');
          if (
            scenario === 'late-resume' ||
            (scenario.startsWith('refresh-') && resumes === 2)
          ) {
            entered.release();
            await completion.promise;
          }
          return {
            thread: { id: 'fixture:original' },
            model: 'fixture:restored',
            modelProvider: scenario === 'non-openai' ? 'custom' : 'openai',
            reasoningEffort: 'high',
          };
        }
        if (method === 'thread/start') {
          starts++;
          return {
            thread: { id: 'fixture:replacement' },
            model: 'fixture:restored',
            modelProvider: 'openai',
            reasoningEffort: 'high',
          };
        }
        if (method === 'turn/start')
          return { turn: { id: 'fixture:after-refresh' } };
        return { data: [], nextCursor: null };
      },
    );
    const manager = new CodexProcessManager({
      applicationRoot: project,
      resolveLaunch: () => ({
        command: process.execPath,
        prefixArguments: [],
        env: process.env,
        packageRoot: project,
        toolchainBin: project,
        version: 'fixture',
      }),
    });
    try {
      const starting = manager.start(project);
      if (scenario === 'late-account' || scenario === 'late-resume') {
        await entered.promise;
        await manager.logout();
        completion.release();
      }
      const state = await starting;
      assert.equal(starts, 0, 'never silently replace a stored conversation');
      if (scenario === 'refresh-existing' || scenario === 'refresh-logout') {
        assert.equal(state.status, 'ready', state.error ?? '');
        assert.equal(state.threadConfiguration?.threadId, 'fixture:original');
        clientEvents.emit('notification', {
          method: 'account/updated',
          params: {},
        });
        await boundedWait(entered.promise);
        assert.equal(
          resumes,
          2,
          'existing thread is revalidated after account refresh',
        );
        assert.equal(manager.getState().threadConfiguration, null);
        await assert.rejects(
          manager.startTurn('ask', 'must wait'),
          /模型配置完成确认/,
        );
        if (scenario === 'refresh-logout') {
          await manager.logout();
          completion.release();
          await new Promise<void>((resolve) => setImmediate(resolve));
          assert.equal(manager.getState().account, null);
          assert.equal(manager.getState().threadConfiguration, null);
        } else {
          const confirmed = deferred();
          const onState = () => {
            if (
              manager.getState().threadConfiguration?.threadId ===
              'fixture:original'
            )
              confirmed.release();
          };
          manager.events.on('state', onState);
          try {
            completion.release();
            await boundedWait(confirmed.promise);
          } finally {
            manager.events.off('state', onState);
          }
          const sent = await manager.startTurn(
            'ask',
            'request after revalidation',
          );
          assert.equal(sent.activeTurn?.id, 'fixture:after-refresh');
          assert.equal(
            sent.activeTurn?.requestSelection?.model,
            'fixture:restored',
          );
        }
        assert.equal(starts, 0);
        continue;
      }
      if (scenario === 'restored' || scenario === 'restored-preference') {
        assert.equal(state.status, 'ready', state.error ?? '');
        assert.equal(state.threadId, 'fixture:original');
        assert.equal(
          state.model,
          scenario === 'restored' ? 'fixture:restored' : 'fixture:preferred',
        );
        assert.equal(
          state.reasoningEffort,
          scenario === 'restored' ? 'high' : 'low',
        );
        assert.equal(state.threadConfiguration?.model, 'fixture:restored');
        assert.equal(state.threadConfiguration?.modelProvider, 'openai');
        assert.equal(state.threadConfiguration?.source, 'thread/resume');
        assert.match(state.modelSelectionNotice!, /无法验证/);
        await assert.rejects(
          manager.startTurn('ask', 'must validate catalog'),
          /不可用/,
        );
        continue;
      }
      assert.equal(state.threadId, null);
      assert.equal(readFileSync(session, 'utf8'), original);
      if (scenario === 'non-openai') {
        assert.equal(state.status, 'error');
        assert.match(state.error!, /未确认为 OpenAI/);
      } else if (scenario === 'failed-resume') {
        assert.equal(state.status, 'error');
        assert.match(state.error!, /未新建或替换会话/);
        assert.match(state.error!, /required MCP unavailable/);
        const recovered = await manager.createConversation();
        assert.equal(
          starts,
          1,
          'only an explicit create replaces the failed conversation',
        );
        assert.equal(recovered.status, 'ready');
        assert.equal(
          recovered.error,
          null,
          'successful creation clears stale resume errors',
        );
        assert.equal(recovered.threadId, 'fixture:replacement');
      } else {
        assert.equal(state.account, null);
        assert.deepEqual(state.models, []);
        assert.equal(state.modelCatalog?.status, 'unauthenticated');
        assert.equal(resumes, scenario === 'late-account' ? 0 : 1);
      }
    } finally {
      completion.release();
      await manager.stop();
      mock.restoreAll();
    }
  }
  console.log(
    'PASS P38 resume failure preservation and late account/resume isolation; liveAccount=false',
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
