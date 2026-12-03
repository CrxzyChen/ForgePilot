import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mock } from 'node:test';
import { CodexProcessManager } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';

// Local protocol probe only. No transport connection, real credentials or API calls.
const root = evidenceRun('p38-account-swap');
const results: unknown[] = [];
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};
for (const lateFailure of [false, true]) {
  const project = join(root, lateFailure ? 'late-error' : 'late-success');
  mkdirSync(join(project, '.aigame', 'local'), { recursive: true });
  writeFileSync(
    join(project, '.aigame', 'local', 'codex-session.json'),
    JSON.stringify({ threadId: 'fixture:thread' }),
  );
  let account = 'A';
  let delayOld = false;
  const oldEntered = deferred();
  const oldRelease = deferred();
  let events!: CodexAppServerClient['events'];
  mock.method(
    CodexAppServerClient.prototype,
    'connect',
    async function (this: CodexAppServerClient) {
      events = this.events;
      return { userAgent: 'local-account-swap-fixture' };
    },
  );
  mock.method(
    CodexAppServerClient.prototype,
    'request',
    async (method: string) => {
      if (method === 'account/read')
        return {
          account: {
            type: 'chatgpt',
            email: `${account}@fixture.invalid`,
            planType: 'plus',
          },
          requiresOpenaiAuth: false,
        };
      if (method === 'model/list') {
        const owner = account;
        if (owner === 'A' && delayOld) {
          oldEntered.release();
          await oldRelease.promise;
          if (lateFailure) throw new Error('old account catalog failed');
        }
        return {
          data: [
            {
              id: `fixture:${owner}`,
              model: `fixture:${owner}`,
              displayName: owner,
              description: 'Local account isolation fixture',
              hidden: false,
              isDefault: true,
              defaultReasoningEffort: 'medium',
              supportedReasoningEfforts: [
                { reasoningEffort: 'medium', description: 'fixture' },
              ],
              inputModalities: ['text'],
            },
          ],
          nextCursor: null,
        };
      }
      if (method === 'thread/resume')
        return {
          thread: { id: 'fixture:thread' },
          model: `fixture:${account}`,
          modelProvider: 'openai',
          reasoningEffort: 'medium',
        };
      if (method === 'turn/start')
        throw new Error('Probe must not submit a turn');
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
  const until = async (predicate: () => boolean) => {
    const started = Date.now();
    while (!predicate()) {
      if (Date.now() - started > 3000)
        throw new Error('Account switch fixture timed out');
      await new Promise<void>((resolve) => setTimeout(resolve, 5));
    }
  };
  try {
    await manager.start(project);
    assert.equal(
      manager.getState().modelCatalog?.models[0]?.model,
      'fixture:A',
    );
    const initialEpoch = manager.getState().modelCatalog!.epoch;
    delayOld = true;
    const oldRefresh = manager.refreshModels();
    await oldEntered.promise;
    account = 'B';
    events.emit('notification', { method: 'account/updated', params: {} });
    assert.deepEqual(
      manager.getState().models,
      [],
      'old visible catalog cleared immediately',
    );
    assert.equal(
      manager.getState().threadConfiguration,
      null,
      'old thread confirmation cleared',
    );
    await until(
      () =>
        manager.getState().modelCatalog?.models[0]?.model === 'fixture:B' &&
        !!manager.getState().threadConfiguration,
    );
    const beforeLate = manager.getState().modelCatalog;
    assert(beforeLate!.epoch > initialEpoch);
    assert.equal(beforeLate!.status, 'fresh');
    oldRelease.release();
    await oldRefresh;
    assert.deepEqual(
      manager.getState().modelCatalog,
      beforeLate,
      'late A response must not overwrite fresh B catalog or error state',
    );
    assert.equal(manager.getState().models[0]?.model, 'fixture:B');
    results.push({
      lateFailure,
      immediateInvalidation: true,
      newAccountCatalogPreserved: true,
      epochChanged: true,
    });
  } finally {
    oldRelease.release();
    await manager.stop();
    mock.restoreAll();
  }
}
const report = {
  result: 'passed',
  liveAccount: false,
  providerCalls: 0,
  root,
  results,
};
writeFileSync(join(root, 'evidence.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
