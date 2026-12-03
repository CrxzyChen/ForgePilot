import assert from 'node:assert/strict';
import { ModelDraftSession } from '../studio/model/model-draft-session.ts';
import { ModelDraft } from '../studio/model/model-draft.ts';
import { ModelDraftClient } from '../studio/electron/renderer/model-draft-client.ts';

const source = JSON.stringify({
  schemaVersion: '1.0.0',
  generatorVersion: 'forgepilot-static-1',
  modelId: 'model:recovery',
  name: 'Original',
  units: 'meters',
  coordinateSystem: 'right-handed-y-up',
  parameters: [],
  materials: [
    { id: 'material:default', name: 'Default', baseColor: [0.5, 0.5, 0.5, 1] },
  ],
  parts: [],
});
const request = {
  path: 'models/test.model.json',
  source,
  sourceHash: 'test-hash',
  command: 'edit' as const,
  operations: [{ kind: 'model.rename', name: 'Edited' }],
};
const session = new ModelDraftSession();
const edited = session.transition(request);
const replacement = new ModelDraftSession();
const undone = replacement.transition({
  ...request,
  source: edited.source,
  command: 'undo',
  checkpoint: edited.checkpoint,
});
assert.equal(undone.source, source);
assert.equal(
  replacement.transition({ ...request, command: 'redo' }).source,
  edited.source,
);
assert.throws(
  () =>
    new ModelDraftSession().transition({
      ...request,
      checkpoint: edited.checkpoint,
    }),
  /不一致/u,
);
assert.throws(() =>
  ModelDraft.recover({ ...edited.checkpoint, past: ['invalid json'] }, 'hash'),
);
assert.throws(() =>
  ModelDraft.recover(
    { ...edited.checkpoint, past: Array(129).fill(source) },
    'hash',
  ),
);
const originalCheckpoint = structuredClone(edited.checkpoint);
const recovered = ModelDraft.recover(edited.checkpoint, 'hash');
edited.checkpoint.past.length = 0;
recovered.undo();
assert.equal(recovered.source, source, 'Recovery owns a defensive copy.');

// Worker transport fixture runs the real session. No native UI claim: test termination,
// late events and close races without timing a machine-dependent expensive mesh.
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  session = new ModelDraftSession();
  blocked = false;
  terminated = false;
  transformResult?: (
    result: ReturnType<ModelDraftSession['transition']>,
  ) => ReturnType<ModelDraftSession['transition']>;
  postMessage(message: {
    id: number;
    request?: typeof request;
    close?: string;
  }) {
    if (message.close) {
      this.session.close(message.close);
      return;
    }
    if (this.blocked) return;
    queueMicrotask(() => {
      if (this.terminated) return;
      try {
        const result = this.session.transition(message.request!);
        this.onmessage?.({
          data: {
            id: message.id,
            result: this.transformResult?.(result) ?? result,
          },
        });
      } catch (error) {
        this.onmessage?.({
          data: {
            id: message.id,
            error: {
              code: 'MODEL_DRAFT_FAILED',
              path: '',
              message: String(error),
            },
          },
        });
      }
    });
  }
  terminate() {
    this.terminated = true;
  }
}
const workers: FakeWorker[] = [];
const client = new ModelDraftClient(() => {
  const worker = new FakeWorker();
  workers.push(worker);
  return worker as unknown as Worker;
});
const result = await client.run(request);
assert.deepEqual(result.checkpoint, originalCheckpoint);
workers[0].blocked = true;
const pending = client.run({ ...request, source: result.source });
const rejected = assert.rejects(pending, /取消/u);
client.dispose();
await rejected;
assert(workers[0].terminated);
assert.equal(
  (await client.run({ ...request, source: result.source, command: 'undo' }))
    .source,
  source,
);
// Late failure from the dead worker must not kill the replacement.
workers[0].onerror?.();
assert.equal(workers[1].terminated, false);
assert.equal(
  (await client.run({ ...request, command: 'redo' })).source,
  result.source,
);
workers[1].blocked = true;
const closing = client.run({ ...request, source: result.source });
const closed = assert.rejects(closing, /关闭/u);
client.close(request.path);
await closed;
await assert.rejects(
  client.run({ ...request, source: result.source, command: 'undo' }),
  /旧的模型草稿历史/u,
);
client.dispose();
for (let i = 0; i < 16; i++) {
  await client.run({ ...request, path: `models/document-${i}.model.json` });
  client.dispose(); // Repeated worker restarts must not bypass the document budget.
}
await assert.rejects(
  client.run({ ...request, path: 'models/over-budget.model.json' }),
  /16/u,
);
client.close('models/document-0.model.json');
await client.run({ ...request, path: 'models/replacement.model.json' });
client.dispose();
let finishLoad!: (value: ReadonlyMap<string, string>) => void;
let loadSignal: AbortSignal | undefined;
const loadingWorker = new FakeWorker();
const loadingClient = new ModelDraftClient(
  () => loadingWorker as unknown as Worker,
  async (_sources, _request, signal) => {
    loadSignal = signal;
    return new Promise((resolve) => {
      finishLoad = resolve;
    });
  },
);
const loading = loadingClient.run(request),
  cancelledLoad = assert.rejects(loading, /取消/);
loadingClient.dispose();
await cancelledLoad;
assert(loadSignal?.aborted);
finishLoad(new Map());
await Promise.resolve();
await Promise.resolve();
assert(loadingWorker.terminated);

// Exercise the actual client accounting boundary using valid, bounded JSON
// checkpoints. This transport fixture does not claim renderer memory/GPU timing.
const checkpoint32MiB = {
  source: result.source,
  past: [
    ...Array<string>(31).fill(source.padEnd(512 * 1024)),
    source.padEnd(512 * 1024 - result.source.length),
  ],
  future: [] as string[],
};
const checkpointBytes = (checkpoint: typeof checkpoint32MiB) =>
  [checkpoint.source, ...checkpoint.past, ...checkpoint.future].reduce(
    (total, text) => total + text.length * 2,
    0,
  );
assert.equal(checkpointBytes(checkpoint32MiB), 32 * 1024 * 1024);
ModelDraft.recover(checkpoint32MiB, 'budget-hash');
const budgetWorkers: FakeWorker[] = [];
const budgetClient = new ModelDraftClient(() => {
  const worker = new FakeWorker();
  budgetWorkers.push(worker);
  return worker as unknown as Worker;
});
try {
  for (let index = 0; index < 4; index++) {
    const filling = budgetClient.run({
      ...request,
      path: `models/budget-${index}.model.json`,
    });
    budgetWorkers.at(-1)!.transformResult = (value) => ({
      ...value,
      checkpoint: structuredClone(checkpoint32MiB),
    });
    await filling;
  }
  // Exactly 128 MiB is accepted; replacing one document must not double count it.
  await budgetClient.run({
    ...request,
    path: 'models/budget-0.model.json',
    source: result.source,
  });
  budgetWorkers.at(-1)!.transformResult = (value) => {
    const checkpoint = structuredClone(checkpoint32MiB);
    checkpoint.past[0] += ' '; // Two UTF-16 bytes over the aggregate limit.
    return { ...value, checkpoint };
  };
  await assert.rejects(
    budgetClient.run({
      ...request,
      path: 'models/budget-0.model.json',
      source: result.source,
    }),
    {
      diagnostic: {
        code: 'MODEL_DRAFT_HISTORY_BUDGET',
        path: '',
        message:
          '模型历史超过内存预算，请先关闭不再编辑的模型。当前修改未应用。',
      },
    },
  );
  assert(budgetWorkers.at(-1)!.terminated);
  // Replacement worker rehydrates the *accepted* checkpoint, not the rejected one.
  const undoBudget = await budgetClient.run({
    ...request,
    path: 'models/budget-0.model.json',
    source: result.source,
    command: 'undo',
  });
  assert.equal(undoBudget.source, checkpoint32MiB.past.at(-1));
  assert.equal(checkpointBytes(undoBudget.checkpoint), 32 * 1024 * 1024);
  const redoBudget = await budgetClient.run({
    ...request,
    path: 'models/budget-0.model.json',
    source: undoBudget.source,
    command: 'redo',
  });
  assert.deepEqual(redoBudget.checkpoint, checkpoint32MiB);
  await assert.rejects(
    budgetClient.run({ ...request, path: 'models/budget-extra.model.json' }),
    {
      diagnostic: {
        code: 'MODEL_DRAFT_HISTORY_BUDGET',
        path: '',
        message:
          '模型历史超过内存预算，请先关闭不再编辑的模型。当前修改未应用。',
      },
    },
  );
  budgetClient.close('models/budget-1.model.json');
  assert.equal(
    (
      await budgetClient.run({
        ...request,
        path: 'models/budget-extra.model.json',
      })
    ).source,
    result.source,
  );
} finally {
  budgetClient.dispose();
}
console.log(
  'P36 history recovery passed: checkpoint validation, byte-exact undo/redo, worker cancellation, late failure isolation, close cancellation, discarded history, exact 128 MiB boundary, rejected-candidate recovery and close-to-reclaim capacity.',
);
