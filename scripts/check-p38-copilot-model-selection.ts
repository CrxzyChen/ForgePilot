import assert from 'node:assert/strict';
import { selectCopilotModel, assertCopilotEffort, reconcileCopilotSelection, captureCopilotTurnSelection, shouldRefreshCopilotCatalog, assertCopilotInputModalities, describeCopilotRunningSelection } from '../studio/electron/copilot-model-selection.ts';

assert.equal(describeCopilotRunningSelection(null), null);
assert.equal(describeCopilotRunningSelection({ status: 'completed' }), null);
assert.match(
  describeCopilotRunningSelection({ status: 'inProgress' })!,
  /未记录/,
);
assert.match(
  describeCopilotRunningSelection({
    status: 'inProgress',
    requestSelection: {
      model: 'fixture:current',
      effort: 'high',
      catalogRevision: 4,
    },
  })!,
  /fixture:current · high/,
);
assert.match(
  describeCopilotRunningSelection({
    status: 'inProgress',
    requestSelection: {
      model: 'fixture:no-effort',
      effort: null,
      catalogRevision: 4,
    },
  })!,
  /未指定推理强度/,
);

// An explicit empty/limited catalog must never be treated as legacy metadata.
assert.doesNotThrow(() => assertCopilotInputModalities({}, ['text', 'image']));
assert.doesNotThrow(() =>
  assertCopilotInputModalities({ inputModalities: ['text', 'image'] }, [
    'image',
  ]),
);
assert.throws(() =>
  assertCopilotInputModalities({ inputModalities: [] }, ['text']),
);
assert.throws(() =>
  assertCopilotInputModalities({ inputModalities: ['text'] }, ['image']),
);
assert.throws(() => assertCopilotInputModalities({}, ['audio']));
assert.throws(() =>
  assertCopilotInputModalities({ inputModalities: null }, ['text']),
);
assert.throws(() =>
  assertCopilotInputModalities({ inputModalities: 'text' }, ['text']),
);
assert.doesNotThrow(() =>
  assertCopilotInputModalities({ inputModalities: ['text', 'future'] }, [
    'text',
  ]),
);
const fixture = (
  model: string,
  efforts: string[],
  defaultReasoningEffort: string,
) => ({
  model,
  defaultReasoningEffort,
  supportedReasoningEfforts: efforts.map((reasoningEffort) => ({
    reasoningEffort,
  })),
});
const models = [
  fixture('fixture:a', ['medium', 'high'], 'medium'),
  fixture('fixture:b', ['low'], 'low'),
  fixture('fixture:empty', [], 'medium'),
  fixture('fixture:future', ['future-effort'], 'future-effort'),
];
assert.equal(
  shouldRefreshCopilotCatalog(
    { status: 'fresh', fetchedAt: 1000 },
    'if-stale',
    60_999,
  ),
  false,
);
assert.equal(
  shouldRefreshCopilotCatalog(
    { status: 'fresh', fetchedAt: 1000 },
    'if-stale',
    61_000,
  ),
  true,
);
assert.equal(
  shouldRefreshCopilotCatalog(
    { status: 'fresh', fetchedAt: 1000 },
    'manual',
    1001,
  ),
  true,
);
assert.equal(
  shouldRefreshCopilotCatalog(
    { status: 'error', fetchedAt: 1000 },
    'if-stale',
    1001,
  ),
  true,
);
assert.equal(
  shouldRefreshCopilotCatalog(
    { status: 'fresh', fetchedAt: 1000 },
    'if-stale',
    999,
  ),
  true,
);
assert.deepEqual(selectCopilotModel(models, 'fixture:a', 'high'), {
  model: 'fixture:a',
  reasoningEffort: 'high',
  adjusted: false,
});
assert.deepEqual(selectCopilotModel(models, 'fixture:b', 'high'), {
  model: 'fixture:b',
  reasoningEffort: 'low',
  adjusted: true,
});
assert.equal(
  selectCopilotModel(models, 'fixture:empty', 'high').reasoningEffort,
  '',
);
assert.equal(
  selectCopilotModel(models, 'fixture:future', 'high').reasoningEffort,
  'future-effort',
);
assert.throws(
  () => selectCopilotModel([fixture('bad', ['low'], 'high')], 'bad', 'low'),
  /默认推理强度/,
);
assert.throws(() => selectCopilotModel(models, 'missing', 'medium'), /不可用/);
assert.throws(
  () => selectCopilotModel([models[0]!, models[0]!], 'fixture:a', 'medium'),
  /歧义/,
);
assert.throws(() => assertCopilotEffort(models, null, 'high'), /不可用/);
assert.throws(() => assertCopilotEffort(models, 'fixture:b', 'high'), /不支持/);
assert.throws(
  () => assertCopilotEffort(models, 'fixture:empty', 'medium'),
  /不支持/,
);
assertCopilotEffort(models, 'fixture:a', 'high');
const removed = reconcileCopilotSelection(models, 'removed', 'high');
assert.equal(removed.model, 'removed');
assert.match(removed.modelSelectionNotice!, /未自动更换/);
assert.throws(
  () =>
    captureCopilotTurnSelection(models, removed.model, removed.reasoningEffort),
  /不可用/,
);
assert.equal(
  reconcileCopilotSelection(models, 'fixture:empty', 'medium').reasoningEffort,
  '',
);
assert.equal(reconcileCopilotSelection([], null, '').model, null);
assert.equal(
  reconcileCopilotSelection([{ ...models[1]!, isDefault: true }], null, 'high')
    .reasoningEffort,
  'low',
);
assert.throws(
  () => captureCopilotTurnSelection(models, 'fixture:b', 'high'),
  /已失效/,
);
assert.equal(
  captureCopilotTurnSelection(models, 'fixture:empty', '').effort,
  null,
);
let current = { model: 'fixture:a', effort: 'high' };
const frozen = captureCopilotTurnSelection(
  models,
  current.model,
  current.effort,
  17,
);
await Promise.resolve();
current = { model: 'fixture:b', effort: 'low' };
assert.deepEqual(frozen, {
  model: 'fixture:a',
  effort: 'high',
  catalogRevision: 17,
});
assert(Object.isFrozen(frozen));
assert.deepEqual(
  captureCopilotTurnSelection(models, current.model, current.effort),
  { model: 'fixture:b', effort: 'low', catalogRevision: 0 },
);
assert.throws(
  () => captureCopilotTurnSelection(models, 'fixture:a', 'high', -1),
  /版本无效/,
);
console.log(
  'PASS Copilot atomic model/effort selection rules; UI and live turn verification NOT_RUN.',
);
