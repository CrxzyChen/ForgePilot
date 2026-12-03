import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  AssetPanelRequests,
  pollAfterCompletion,
} from '../studio/electron/renderer/features/asset-jobs/index.ts';
import type { AssetCandidatePreviewState } from '../studio/electron/renderer/features/asset-jobs/asset-panel-requests.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const jobs = (sha = 'hash-a', second = true) => [
  {
    id: 'job:one',
    candidates: [
      { id: 'candidate:audio', sha256: sha, mime: 'audio/wav' },
      ...(second
        ? [{ id: 'candidate:image', sha256: 'hash-b', mime: 'image/png' }]
        : []),
    ],
  },
];

let now = 1;
let active = 0;
let peak = 0;
const calls: string[] = [];
const first = deferred<string>();
let published: Record<string, string> = {};
let publications = 0;
const requests = new AssetPanelRequests(
  async (_job, id) => {
    calls.push(id);
    peak = Math.max(peak, ++active);
    const result =
      calls.length === 1 ? await first.promise : `data:${calls.length}`;
    active--;
    return result;
  },
  (value) => {
    published = value;
    publications++;
  },
  () => now,
);

requests.updateCandidates(jobs());
assert.equal(calls.length, 0, 'hidden panel does not decode');
requests.setPreviewActive(true);
for (let i = 0; i < 20; i++) requests.updateCandidates(jobs());
assert.equal(calls.length, 1, 'in-flight candidate is deduplicated');
first.resolve('data:audio');
await flush();
assert.equal(peak, 1, 'media IPC concurrency is bounded');
assert.equal(calls.length, 2);
for (let i = 0; i < 20; i++) requests.updateCandidates(jobs());
requests.setPreviewActive(false);
requests.setPreviewActive(true);
await flush();
assert.equal(calls.length, 2, 'poll and panel re-entry reuse both media kinds');
assert.equal(publications, 2, 'unchanged polls do not republish base64');
requests.updateCandidates(jobs('hash-new', false));
assert.equal(
  published['candidate:audio'],
  undefined,
  'old content hash is invalidated',
);
await flush();
assert.equal(calls.length, 3);
assert.deepEqual(Object.keys(published), ['candidate:audio']);
requests.updateCandidates([
  ...jobs('hash-new', false),
  {
    id: 'job:new',
    candidates: [{ id: 'candidate:new', sha256: 'new', mime: 'audio/mpeg' }],
  },
]);
await flush();
assert.equal(calls.length, 4, 'new candidate is discovered');

let attempts = 0;
let failureStates: Record<string, AssetCandidatePreviewState> = {};
const failures = new AssetPanelRequests(
  async () => {
    attempts++;
    if (attempts === 1) throw new Error('missing fixture');
    return 'data:recovered';
  },
  () => {},
  () => now,
  (states) => {
    failureStates = states;
  },
);
failures.setPreviewActive(true);
failures.updateCandidates(jobs('hash-a', false));
await flush();
assert.equal(failureStates['candidate:audio']?.status, 'error');
assert.equal(failureStates['candidate:audio']?.message, 'missing fixture');
assert.equal(failureStates['candidate:audio']?.retryAfter, now + 30_000);
for (let i = 0; i < 50; i++) failures.updateCandidates(jobs('hash-a', false));
assert.equal(attempts, 1, 'failure does not retry every poll');
now += 30_000;
failures.updateCandidates(jobs('hash-a', false));
await flush();
assert.equal(attempts, 2, 'bounded retry can recover');
assert.deepEqual(failureStates['candidate:audio'], { status: 'ready' });
failures.dispose();

{
  const firstModel = deferred<string>();
  let modelCalls = 0,
    modelActive = 0,
    modelPeak = 0,
    statePublications = 0;
  let previews: Record<string, string> = {};
  let states: Record<string, AssetCandidatePreviewState> = {};
  const modelJobs = (previewHash: string | null) => [
    {
      id: 'job:model',
      candidates: [
        {
          id: 'candidate:model',
          sha256: 'same-glb',
          mime: 'model/gltf-binary',
          ...(previewHash
            ? {
                previewImage: {
                  path: 'preview.png',
                  sha256: previewHash,
                  mime: 'image/png',
                },
              }
            : {}),
        },
        {
          id: 'candidate:no-image',
          sha256: 'other-glb',
          mime: 'model/gltf-binary',
        },
        { id: 'candidate:photo', sha256: 'photo', mime: 'image/png' },
        { id: 'candidate:music', sha256: 'music', mime: 'audio/wav' },
      ],
    },
  ];
  const models = new AssetPanelRequests(
    async (_jobId, candidateId) => {
      modelCalls++;
      modelPeak = Math.max(modelPeak, ++modelActive);
      try {
        return modelCalls === 1
          ? await firstModel.promise
          : `data:${candidateId}-${modelCalls}`;
      } finally {
        modelActive--;
      }
    },
    (value) => {
      previews = value;
    },
    () => now,
    (value) => {
      states = value;
      statePublications++;
    },
  );
  models.updateCandidates(modelJobs('preview-old'));
  assert.equal(modelCalls, 0, 'hidden models do not decode');
  assert.equal(states['candidate:model']?.status, 'queued');
  assert.equal(states['candidate:no-image']?.status, 'unavailable');
  models.setPreviewActive(true);
  assert.equal(
    modelCalls,
    1,
    'model with supplier thumbnail enters the existing queue',
  );
  assert.equal(states['candidate:model']?.status, 'loading');
  models.updateCandidates(modelJobs('preview-new'));
  firstModel.resolve('data:obsolete-thumbnail');
  await flush();
  assert.equal(
    modelPeak,
    1,
    'model, image and audio previews share one decode slot',
  );
  assert.equal(
    modelCalls,
    4,
    'new thumbnail revision loads and missing thumbnail creates no IPC',
  );
  assert.equal(
    previews['candidate:model'],
    'data:candidate:model-2',
    'late old thumbnail cannot publish for new version',
  );
  assert.equal(previews['candidate:no-image'], undefined);
  assert.equal(states['candidate:model']?.status, 'ready');
  const publicationCount = statePublications;
  for (let i = 0; i < 50; i++)
    models.updateCandidates(modelJobs('preview-new'));
  models.setPreviewActive(false);
  models.setPreviewActive(true);
  await flush();
  assert.equal(
    modelCalls,
    4,
    'unchanged model thumbnails survive polling and panel re-entry',
  );
  assert.equal(
    statePublications,
    publicationCount,
    'unchanged preview states are not republished',
  );
  models.updateCandidates(modelJobs('preview-next'));
  assert.equal(
    previews['candidate:model'],
    undefined,
    'thumbnail-only hash update retires cached image',
  );
  await flush();
  assert.equal(modelCalls, 5);
  models.updateCandidates(modelJobs(null));
  await flush();
  assert.equal(
    previews['candidate:model'],
    undefined,
    'removed thumbnail retires cached image',
  );
  assert.equal(states['candidate:model']?.status, 'unavailable');
  assert.equal(
    modelCalls,
    5,
    'missing thumbnail does not cause retry requests',
  );
  models.updateCandidates([]);
  assert.deepEqual(states, {}, 'removed candidate clears its status');
  models.dispose();
}

{
  let emptyCalls = 0;
  let states: Record<string, AssetCandidatePreviewState> = {};
  const empty = new AssetPanelRequests(
    async () => {
      emptyCalls++;
      return '';
    },
    () => {},
    () => now,
    (value) => {
      states = value;
    },
  );
  empty.setPreviewActive(true);
  empty.updateCandidates(jobs('empty', false));
  await flush();
  assert.equal(
    states['candidate:audio']?.status,
    'error',
    'empty payload is a visible failure, not ready',
  );
  for (let i = 0; i < 50; i++) empty.updateCandidates(jobs('empty', false));
  await flush();
  assert.equal(emptyCalls, 1, 'empty preview observes the same cooldown');
  empty.dispose();
}

const obsolete = deferred<string>();
let latePublications = 0;
let lateStatePublications = 0;
const oldWorkspace = new AssetPanelRequests(
  () => obsolete.promise,
  () => {
    latePublications++;
  },
  Date.now,
  () => {
    lateStatePublications++;
  },
);
oldWorkspace.setPreviewActive(true);
oldWorkspace.updateCandidates(jobs());
oldWorkspace.dispose();
const statePublicationsBeforeReply = lateStatePublications;
obsolete.resolve('data:old-project');
await flush();
assert.equal(
  latePublications,
  0,
  'old workspace reply cannot reach new workspace',
);
assert.equal(
  lateStatePublications,
  statePublicationsBeforeReply,
  'old workspace reply cannot publish preview states',
);

const suspended = deferred<string>();
let suspendedCalls = 0;
const hidden = new AssetPanelRequests(
  async () => {
    suspendedCalls++;
    return suspended.promise;
  },
  () => {},
);
hidden.setPreviewActive(true);
hidden.updateCandidates(jobs());
hidden.setPreviewActive(false);
suspended.resolve('data:first');
await flush();
assert.equal(suspendedCalls, 1, 'leaving panel stops the remaining queue');
hidden.setPreviewActive(true);
await flush();
assert.equal(suspendedCalls, 2);
hidden.dispose();

const read = deferred<void>();
let readCount = 0;
const running = requests.refresh(async () => {
  readCount++;
  await read.promise;
});
await flush();
for (let i = 0; i < 20; i++)
  assert.equal(
    requests.refresh(async () => {
      readCount++;
    }),
    running,
  );
assert.equal(readCount, 1, 'slow list does not overlap');
read.resolve();
await running;
assert.equal(readCount, 2, 'manual writes get one trailing fresh read');
await assert.rejects(
  requests.refresh(async () => {
    throw new Error('read failed');
  }),
);
await requests.refresh(async () => {
  readCount++;
});
assert.equal(readCount, 3, 'refresh failure does not lock future reads');
requests.dispose();
await requests.refresh(async () => {
  readCount++;
});
assert.equal(readCount, 3);

const slowPoll = deferred<void>();
let polls = 0;
let errors = 0;
const stop = pollAfterCompletion(
  async () => {
    polls++;
    await slowPoll.promise;
  },
  () => {
    errors++;
  },
  5,
);
await sleep(40);
assert.equal(polls, 1, 'slow backend does not accumulate interval work');
stop();
slowPoll.resolve();
await sleep(20);
assert.equal(polls, 1, 'stopping during await does not reschedule');
const stopRecovery = pollAfterCompletion(
  async () => {
    polls++;
    if (polls === 2) throw new Error('one poll failed');
  },
  () => {
    errors++;
  },
  5,
);
await sleep(30);
stopRecovery();
assert.equal(errors, 1);
assert(polls >= 3, 'poll resumes after an error');
console.log(
  JSON.stringify(
    {
      gate: 'P31 asset panel request lifecycle',
      cache: 'hash-bound image/audio/model-thumbnail and thumbnail revision',
      visiblePreviewStates: true,
      missingThumbnailDoesNotRequest: true,
      maxPreviewConcurrency: peak,
      slowPollSingleFlight: true,
      trailingRefresh: true,
      retryCooldownMs: 30000,
      staleWorkspaceSuppressed: true,
      result: 'passed',
    },
    null,
    2,
  ),
);
