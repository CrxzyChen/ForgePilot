import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { mock } from 'node:test';
import {
  AssetJobsSession,
  type AssetJobsPorts,
} from '../studio/electron/renderer/features/asset-jobs/index.ts';
import type {
  AssetProviderHealth,
  StudioAssetJob,
} from '../studio/contracts/commands/asset-jobs.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
// UI projection only: durable job execution is covered by broker acceptance.
const job = (id: string) =>
  ({
    id,
    status: 'awaitingReview',
    candidates: [{ id: `${id}-candidate`, sha256: id, mime: 'image/png' }],
  }) as StudioAssetJob;
const provider: AssetProviderHealth = {
  id: 'local-placeholder',
  kind: 'image',
  model: 'deterministic-image',
  available: true,
  paid: false,
  testOnly: true,
  reason: '',
  costPerCandidateCny: 0,
  models: [
    {
      id: 'deterministic-image',
      label: 'Local',
      kind: 'image',
      available: true,
      reason: '',
      maxVariants: 1,
      costPerCandidateCny: 0,
      costConfigured: true,
      defaults: { size: 256 },
    },
  ],
};
function fixture(overrides: Partial<AssetJobsPorts> = {}) {
  const routes: string[] = [];
  const previews: string[] = [];
  const ports: AssetJobsPorts = {
    commands: {
      submit: async () => ({ ok: true, value: job('submitted') }),
      run: async () => ({ ok: true, value: job('run') }),
      retry: async () => ({ ok: true, value: job('retry') }),
      cancel: async () => ({ ok: true, value: job('cancel') }),
      reject: async () => ({ ok: true, value: job('reject') }),
      regenerate: async () => ({ ok: true, value: job('regenerate') }),
      reconcile: async () => ({ ok: true, value: job('reconcile') }),
    },
    list: async () => [job('current')],
    providers: async () => [provider],
    preview: async (id) => {
      previews.push(id);
      return `data:${id}`;
    },
    readRouting: async () => 'routing',
    onRouting: (source) => {
      routes.push(source);
    },
    ...overrides,
  };
  const session = new AssetJobsSession(ports);
  const disconnect = session.connect();
  return { session, disconnect, ports, routes, previews };
}
{
  const f = fixture();
  let notifications = 0;
  const unsubscribe = f.session.subscribe(() => {
    notifications++;
  });
  f.session.updateDraft((draft) => ({
    ...draft,
    prompt: 'keep draft',
    parameters: { size: 512 },
  }));
  await f.session.refresh();
  assert.equal(f.session.getSnapshot().assetJobDraft.prompt, 'keep draft');
  assert.equal(f.session.getSnapshot().assetJobDraft.variants, 1);
  assert.equal(f.session.getSnapshot().assetJobDraft.parameters.size, 512);
  assert.deepEqual(f.routes, ['routing']);
  assert.deepEqual(f.previews, []);
  unsubscribe();
  const count = notifications;
  f.session.setView('all');
  assert.equal(notifications, count);
  f.disconnect();
  const snapshot = f.session.getSnapshot();
  f.session.updateDraft((draft) => ({ ...draft, prompt: 'closed' }));
  assert.equal(f.session.getSnapshot(), snapshot);
}
{
  const pending = deferred<StudioAssetJob[]>();
  const f = fixture({ list: () => pending.promise });
  const read = f.session.refresh();
  await flush();
  f.disconnect();
  const reconnect = f.session.connect();
  f.session.updateDraft((draft) => ({ ...draft, prompt: 'new lifetime' }));
  const snapshot = f.session.getSnapshot();
  pending.resolve([job('old')]);
  await read;
  assert.equal(f.session.getSnapshot(), snapshot);
  assert.deepEqual(f.routes, []);
  f.disconnect(); // Old cleanup must not dispose the new owner.
  f.session.setView('all');
  assert.equal(f.session.getSnapshot().assetJobView, 'all');
  reconnect();
}
{
  const routing = deferred<string>();
  const f = fixture({ readRouting: () => routing.promise });
  const read = f.session.refresh();
  await flush();
  const latest: string[] = [];
  f.session.setRoutingReceiver((source) => {
    latest.push(source);
  });
  routing.resolve('latest');
  await read;
  assert.deepEqual(latest, ['latest']);
  assert.deepEqual(f.routes, []);
  f.disconnect();
}
{
  const routing = deferred<string>();
  const f = fixture({ readRouting: () => routing.promise });
  const read = f.session.refresh();
  await flush();
  f.disconnect();
  routing.resolve('stale');
  await read;
  assert.deepEqual(f.routes, []);
}
{
  let calls = 0;
  const pending = deferred<StudioAssetJob[]>();
  const f = fixture({
    list: async () => {
      calls++;
      return calls === 1 ? pending.promise : [job('fresh')];
    },
  });
  const stop = f.session.poll(false, (error) => {
    throw error;
  });
  await flush();
  assert.equal(
    calls,
    0,
    'Inactive asset panel has no projection consumer and performs no polling',
  );
  const firstRefresh = f.session.refresh();
  await flush();
  const refresh = f.session.refresh();
  await flush();
  assert.equal(
    calls,
    1,
    'Explicit refreshes still share one request owner while the panel is inactive',
  );
  pending.resolve([job('background')]);
  await Promise.all([firstRefresh, refresh]);
  assert.equal(calls, 2);
  assert.equal(f.session.getSnapshot().assetJobs[0].id, 'fresh');
  assert.deepEqual(f.previews, []);
  stop();
  f.disconnect();
}
{
  mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const f = fixture({
    list: async () => {
      calls++;
      return [job(`revision-${calls}`)];
    },
  });
  try {
    const hidden = f.session.poll(false, (error) => {
      throw error;
    });
    mock.timers.tick(5000);
    await flush();
    assert.equal(calls, 0, 'Inactive session never begins a delayed list');
    hidden();
    const first = f.session.poll(true, (error) => {
      throw error;
    });
    await flush();
    assert.equal(calls, 1, 'Entering the asset panel refreshes immediately');
    mock.timers.tick(1000);
    await flush();
    assert.equal(calls, 2, 'Mounted panel retains progress polling');
    first();
    f.session.poll(false, (error) => {
      throw error;
    });
    mock.timers.tick(5000);
    await flush();
    assert.equal(
      calls,
      2,
      'Leaving cancels the next scheduled projection read',
    );
    f.session.poll(true, (error) => {
      throw error;
    });
    await flush();
    assert.equal(
      calls,
      3,
      'Reentering immediately reads the latest broker state',
    );
    assert.equal(f.session.getSnapshot().assetJobs[0].id, 'revision-3');
    f.disconnect();
    mock.timers.tick(5000);
    await flush();
    assert.equal(calls, 3, 'Project disposal cancels polling');
  } finally {
    f.disconnect();
    mock.timers.reset();
  }
}
{
  const preview = deferred<string>();
  const f = fixture({ preview: () => preview.promise });
  const stop = f.session.poll(true, (error) => {
    throw error;
  });
  await flush();
  f.disconnect();
  const reconnect = f.session.connect();
  const snapshot = f.session.getSnapshot();
  preview.resolve('data:stale');
  await flush();
  assert.equal(f.session.getSnapshot(), snapshot);
  assert.deepEqual(snapshot.assetCandidatePreviews, {});
  assert.deepEqual(snapshot.assetCandidatePreviewStates, {});
  stop();
  reconnect();
}
{
  const modelJob = job('model');
  modelJob.candidates = [
    {
      ...modelJob.candidates[0],
      mime: 'model/gltf-binary',
      previewImage: {
        path: 'preview.png',
        sha256: 'preview-sha',
        mime: 'image/png',
      },
    },
    {
      ...modelJob.candidates[0],
      id: 'model-without-thumbnail',
      mime: 'model/gltf-binary',
    },
  ];
  let calls = 0;
  const f = fixture({
    list: async () => [modelJob],
    preview: async () => {
      calls++;
      throw new Error('ASSET_CANDIDATE_HASH_MISMATCH: 模型预览哈希不一致。');
    },
  });
  const stop = f.session.poll(true, (error) => {
    throw error;
  });
  await flush();
  assert.equal(calls, 1);
  const states = f.session.getSnapshot().assetCandidatePreviewStates;
  assert.equal(
    states['model-candidate']?.status,
    'error',
    'candidate preview error reaches the UI snapshot',
  );
  assert.match(states['model-candidate']?.message ?? '', /HASH_MISMATCH/);
  assert.equal(states['model-without-thumbnail']?.status, 'unavailable');
  await f.session.refresh();
  assert.equal(calls, 1, 'session refresh does not bypass preview cooldown');
  stop();
  f.disconnect();
  const reconnect = f.session.connect();
  assert.deepEqual(
    f.session.getSnapshot().assetCandidatePreviewStates,
    {},
    'new project lifetime clears old preview errors',
  );
  reconnect();
}
{
  const f = fixture();
  const pending = deferred<{ ok: true; value: StudioAssetJob }>();
  const inputs: unknown[] = [];
  f.ports.commands.submit = (input) => {
    inputs.push(input);
    return pending.promise;
  };
  f.session.updateDraft((draft) => ({ ...draft, prompt: 'submitted' }));
  const action = f.session.actionsForCurrentLifetime().submit('credential');
  f.session.updateDraft((draft) => ({ ...draft, prompt: 'new input' }));
  pending.resolve({ ok: true, value: job('submitted') });
  await action;
  assert.equal(f.session.getSnapshot().assetJobDraft.prompt, 'new input');
  assert.equal((inputs[0] as { prompt: string }).prompt, 'submitted');
  f.disconnect();
}
{
  const f = fixture();
  const actions = f.session.actionsForCurrentLifetime();
  let calls = 0;
  f.ports.commands.reject = async () => {
    calls++;
    return { ok: true, value: job('bad') };
  };
  f.disconnect();
  const reconnect = f.session.connect();
  assert.equal(
    await actions.reject('one', 'candidate', 'late dialog'),
    undefined,
  );
  assert.equal(calls, 0);
  assert.equal(actions.current(), false);
  reconnect();
}
{
  const f = fixture();
  const pending = deferred<{ ok: true; value: StudioAssetJob }>();
  let refreshes = 0;
  f.ports.list = async () => {
    refreshes++;
    return [];
  };
  f.ports.commands.reject = () => pending.promise;
  const action = f.session
    .actionsForCurrentLifetime()
    .reject('one', 'candidate', 'review rejected');
  f.disconnect();
  const reconnect = f.session.connect();
  pending.resolve({ ok: true, value: job('old') });
  assert.equal(await action, undefined);
  assert.equal(refreshes, 0);
  reconnect();
}
const paths = [
  'scripts/check-r9-asset-jobs-session.ts',
  'studio/electron/renderer/features/asset-jobs/index.ts',
  'studio/electron/renderer/features/asset-jobs/asset-jobs-session.ts',
  'studio/electron/renderer/features/asset-jobs/asset-panel-requests.ts',
  'studio/electron/renderer/features/asset-jobs/use-asset-jobs-session.ts',
];
const output = mkdtempSync(resolve('artifacts/r9-asset-jobs-session-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      groups: 11,
      scope:
        'Asset UI projection lifecycle: inactive pause, immediate reentry, explicit refresh, coalescing and disposal; broker execution checked separately',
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
console.log(JSON.stringify({ passed: true, groups: 11, output }));
