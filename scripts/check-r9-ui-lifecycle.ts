import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DocumentSession,
  DocumentSynchronization,
} from '../studio/electron/renderer/features/documents/index.ts';
import { CopilotSession } from '../studio/electron/renderer/features/copilot/index.ts';
import {
  AssetJobsSession,
  type AssetJobsPorts,
} from '../studio/electron/renderer/features/asset-jobs/index.ts';
import { SettingsSession } from '../studio/electron/renderer/features/settings/index.ts';
import type { StudioDesktopApi } from '../studio/electron/contracts.ts';
import type { CodexStudioState } from '../studio/electron/codex-process-manager.ts';
import type { StudioSettingsSnapshot } from '../studio/settings/studio-settings-service.ts';
import type { StudioAssetJob } from '../studio/contracts/commands/asset-jobs.ts';

const ok = <T>(value: T) => ({ ok: true as const, value });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const timers = new Map<number, () => void>();
let timerId = 0;
const originalSet = globalThis.setTimeout,
  originalClear = globalThis.clearTimeout;
// Isolated test process: deterministic scheduler, no sleeps or real browser timers.
globalThis.setTimeout = ((callback: () => void) => {
  const id = ++timerId;
  timers.set(id, callback);
  return id;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id: number) => {
  timers.delete(id);
}) as unknown as typeof clearTimeout;
const counts: Array<Record<string, number>> = [];
try {
  for (let cycle = 0; cycle < 3; cycle++) {
    const root = resolve(`artifacts/lifecycle-project-${cycle}`);
    const state = {
      projectRoot: root,
      threadId: `thread-${cycle}`,
      goal: null,
    } as CodexStudioState;
    const codexListeners = new Set<(value: CodexStudioState) => void>();
    const externalListeners = new Set<() => void>();
    const blurListeners = new Set<() => void>();
    const codexRead = deferred<ReturnType<typeof ok<CodexStudioState>>>();
    const settingsRead =
      deferred<ReturnType<typeof ok<StudioSettingsSnapshot>>>();
    const workspaceRead = deferred<number>();
    const assetRead = deferred<StudioAssetJob[]>();
    let publications = 0,
      errors = 0,
      reads = 0;
    const unsupported = async (): Promise<never> => {
      throw new Error('Unexpected write in lifecycle test');
    };
    const codexPorts: StudioDesktopApi['codex'] = {
      getState: () => codexRead.promise,
      onState: (listener) => {
        codexListeners.add(listener);
        return () => {
          codexListeners.delete(listener);
        };
      },
      importAttachment: unsupported,
      login: unsupported,
      logout: unsupported,
      decideApproval: unsupported,
      startTurn: unsupported,
      interruptTurn: unsupported,
      retryTurn: unsupported,
      createConversation: unsupported,
      selectConversation: unsupported,
      loadOlderHistory: unsupported,
      stopGoal: unsupported,
      clearGoal: unsupported,
      setGoalStatus: unsupported,
      setModel: unsupported,
      setReasoningEffort: unsupported,
      setPermission: unsupported,
      refreshModels: unsupported,
      setDevelopmentPolicy: unsupported,
      setGoal: unsupported,
      authorizeGoalChanges: unsupported,
    };
    const settingsPorts: StudioDesktopApi['settings'] = {
      get: () => settingsRead.promise,
      update: unsupported,
      reset: unsupported,
      credentials: {
        providers: unsupported,
        list: unsupported,
        set: unsupported,
        remove: unsupported,
        discoverModels: unsupported,
      },
    };
    const assetPorts: AssetJobsPorts = {
      list: () => {
        reads++;
        return assetRead.promise;
      },
      providers: async () => [],
      preview: unsupported,
      readRouting: async () => null,
      onRouting: () => {
        publications++;
      },
      commands: {
        submit: unsupported,
        run: unsupported,
        retry: unsupported,
        cancel: unsupported,
        reject: unsupported,
        regenerate: unsupported,
        reconcile: unsupported,
      },
    };
    const documents = new DocumentSession([]),
      copilot = new CopilotSession(root, codexPorts),
      assets = new AssetJobsSession(assetPorts),
      settings = new SettingsSession(settingsPorts);
    const close = [
      documents.connect(),
      copilot.connect(),
      assets.connect(),
      settings.connect(),
    ];
    const unsubscribe = [
      documents.subscribe,
      copilot.subscribe,
      assets.subscribe,
      settings.subscribe,
    ].map((subscribe) =>
      subscribe(() => {
        publications++;
      }),
    );
    const synchronization = new DocumentSynchronization(documents, 'focus', {
      snapshot: () => workspaceRead.promise,
      publishSnapshot: () => {
        publications++;
      },
      readText: unsupported,
      saveAll: unsupported,
      onError: () => {
        errors++;
      },
      onExternalChange: (listener) => {
        externalListeners.add(listener);
        return () => {
          externalListeners.delete(listener);
        };
      },
      onBlur: (listener) => {
        blurListeners.add(listener);
        return () => {
          blurListeners.delete(listener);
        };
      },
      setTimer: (callback) => {
        const id = ++timerId;
        timers.set(id, callback);
        return id;
      },
      clearTimer: (id) => {
        timers.delete(id);
      },
    });
    assets.poll(false, () => {
      errors++;
    });
    const pendingSettings = settings.load('studio');
    const pendingDocuments = synchronization.refresh();
    await flush();
    assert.equal(codexListeners.size, 1);
    assert.equal(externalListeners.size, 1);
    assert.equal(blurListeners.size, 1);
    const lateCodex = [...codexListeners][0];
    const lateExternal = [...externalListeners][0];
    // React unmount semantics: store subscribers detach and all effect owners clean up.
    unsubscribe.forEach((release) => release());
    synchronization.dispose();
    close.reverse().forEach((release) => release());
    const publishedAtClose = publications;
    lateCodex(state);
    lateExternal();
    codexRead.resolve(ok(state));
    settingsRead.resolve(
      ok({
        schemaVersion: '1.0.0',
        scope: 'studio',
        storage: 'global-user',
        values: { autosave: 'delay' },
      }),
    );
    workspaceRead.resolve(123);
    assetRead.resolve([]);
    await Promise.all([pendingSettings, pendingDocuments]);
    await flush();
    assert.equal(publications, publishedAtClose);
    assert.equal(errors, 0);
    assert.equal(reads, 1, 'Closed polling must not schedule another request');
    assert.equal(timers.size, 0);
    assert.equal(
      codexListeners.size + externalListeners.size + blurListeners.size,
      0,
    );
    assert.equal(copilot.getSnapshot().codex, null);
    assert.equal(settings.getSnapshot().studioPreferences.autosave, 'off');
    counts.push({
      cycle,
      timers: timers.size,
      subscriptions:
        codexListeners.size + externalListeners.size + blurListeners.size,
      latePublications: publications - publishedAtClose,
      errors,
      assetReads: reads,
    });
  }
} finally {
  globalThis.setTimeout = originalSet;
  globalThis.clearTimeout = originalClear;
}
const files = ['scripts/check-r9-ui-lifecycle.ts'];
for (const slice of ['documents', 'copilot', 'asset-jobs', 'settings']) {
  const directory = `studio/electron/renderer/features/${slice}`;
  files.push(
    ...readdirSync(directory)
      .filter((name) => /\.tsx?$/u.test(name))
      .map((name) => `${directory}/${name}`),
  );
}
const output = mkdtempSync(resolve('artifacts/r9-ui-lifecycle-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      counts,
      scope:
        'Four real session owners and document synchronization; deterministic pending transport/timer fixture, not a project-switch UI claim',
      sources: Object.fromEntries(
        files.map((file) => [
          file,
          createHash('sha256').update(readFileSync(file)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, cycles: counts.length, output }));
