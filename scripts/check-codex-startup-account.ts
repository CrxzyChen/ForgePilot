/// <reference types="node" />
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mock } from 'node:test';
import { CodexProcessManager } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';

const root = mkdtempSync(join(resolve('artifacts'), 'codex-startup-account-'));
const results: string[] = [];
for (const scenario of [
  'initialize-notification',
  'read-notification',
  'refresh-failure',
  'stop-during-refresh',
]) {
  const project = join(root, scenario);
  mkdirSync(project);
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  let entered!: () => void;
  const pending = new Promise<void>((done) => {
    entered = done;
  });
  let events!: CodexAppServerClient['events'];
  let reads = 0;
  let starts = 0;
  mock.method(
    CodexAppServerClient.prototype,
    'connect',
    async function (this: CodexAppServerClient) {
      events = this.events;
      if (scenario !== 'read-notification')
        events.emit('notification', { method: 'account/updated', params: {} });
      return { userAgent: 'startup-fixture' };
    },
  );
  mock.method(
    CodexAppServerClient.prototype,
    'request',
    async (method: string) => {
      if (method === 'account/read') {
        reads++;
        if (scenario === 'read-notification' && reads === 1) {
          queueMicrotask(() =>
            events.emit('notification', {
              method: 'account/updated',
              params: {},
            }),
          );
          return { account: { type: 'apiKey' }, requiresOpenaiAuth: false };
        }
        entered();
        await gate;
        if (scenario === 'refresh-failure')
          throw new Error('fixture account refresh failed');
        return { account: { type: 'apiKey' }, requiresOpenaiAuth: false };
      }
      if (method === 'model/list')
        return {
          data: [
            {
              id: 'fixture:model',
              model: 'fixture:model',
              displayName: 'Fixture',
              hidden: false,
              isDefault: true,
              supportedReasoningEfforts: [
                { reasoningEffort: 'medium', description: 'Fixture' },
              ],
              defaultReasoningEffort: 'medium',
            },
          ],
          nextCursor: null,
        };
      if (method === 'thread/start') {
        starts++;
        return {
          thread: { id: 'fixture:thread' },
          model: 'fixture:model',
          modelProvider: 'openai',
          reasoningEffort: 'medium',
        };
      }
      if (method === 'mcpServerStatus/list')
        return {
          data: [
            {
              name: 'ai-game-engine',
              runtimeStatus: 'ready',
              tools: { 'project.get_info': {} },
            },
          ],
        };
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
    let settled = false;
    const starting = manager.start(project).then((state) => {
      settled = true;
      return state;
    });
    await pending;
    await new Promise<void>((done) => setImmediate(done));
    assert.equal(
      settled,
      false,
      'startup must await the account notification and confirmed project session',
    );
    if (scenario === 'stop-during-refresh') await manager.stop();
    release();
    const ready = await starting;
    if (scenario === 'stop-during-refresh') {
      assert.equal(ready.status, 'stopped');
      assert.equal(ready.account, null);
      assert.equal(starts, 0, 'late refresh must not revive a stopped session');
    } else if (scenario === 'refresh-failure') {
      assert.equal(ready.status, 'error');
      assert.match(ready.error!, /fixture account refresh failed/);
      assert.equal(starts, 0);
    } else {
      assert.equal(ready.status, 'ready');
      assert.equal(ready.threadConfiguration?.threadId, 'fixture:thread');
      assert.equal(ready.mcpServers[0]?.toolCount, 1);
      assert.equal(starts, 1, 'one startup must not create duplicate sessions');
      assert.equal(reads, scenario === 'read-notification' ? 2 : 1);
    }
    results.push(scenario);
  } finally {
    release();
    await manager.stop();
    mock.restoreAll();
  }
}
const report = {
  result: 'PASS',
  liveAccount: false,
  providerCalls: 0,
  cases: results,
};
writeFileSync(join(root, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
