import assert from 'node:assert/strict';
import { reconcileCopilotThreadConfiguration } from '../studio/electron/copilot-thread-configuration.ts';
import { captureCopilotTurnSelection } from '../studio/electron/copilot-model-selection.ts';

const models = [
  {
    model: 'fixture:restored',
    defaultReasoningEffort: 'medium',
    supportedReasoningEfforts: [
      { reasoningEffort: 'medium' },
      { reasoningEffort: 'high' },
    ],
  },
  {
    model: 'fixture:no-effort',
    defaultReasoningEffort: 'medium',
    supportedReasoningEfforts: [],
  },
];
type Response = Parameters<typeof reconcileCopilotThreadConfiguration>[0];
const response: Response = {
  thread: { id: 'fixture:thread' },
  model: 'fixture:restored',
  modelProvider: 'openai',
  reasoningEffort: 'high',
};
const restored = reconcileCopilotThreadConfiguration(
  response,
  models,
  'thread/resume',
  'fixture:thread',
);
assert.equal(restored.model, 'fixture:restored');
assert.equal(restored.reasoningEffort, 'high');
assert.equal(restored.modelSelectionNotice, null);
assert.equal(restored.threadConfiguration.source, 'thread/resume');
assert.throws(
  () =>
    reconcileCopilotThreadConfiguration(
      response,
      models,
      'thread/resume',
      'wrong',
    ),
  /身份/,
);
for (const modelProvider of ['custom', '', 'azure']) {
  assert.throws(
    () =>
      reconcileCopilotThreadConfiguration(
        { ...response, modelProvider },
        models,
        'thread/start',
      ),
    /未确认为 OpenAI/,
  );
}
const removed = reconcileCopilotThreadConfiguration(
  { ...response, model: 'unavailable' },
  models,
  'thread/resume',
);
assert.equal(removed.model, 'unavailable');
assert.match(removed.modelSelectionNotice!, /无法验证/);
assert.throws(
  () =>
    captureCopilotTurnSelection(models, removed.model, removed.reasoningEffort),
  /不可用/,
);
const invalidEffort = reconcileCopilotThreadConfiguration(
  { ...response, reasoningEffort: 'low' },
  models,
  'thread/resume',
);
assert.equal(invalidEffort.reasoningEffort, 'low');
assert.match(invalidEffort.modelSelectionNotice!, /无法验证/);
assert.throws(
  () =>
    captureCopilotTurnSelection(
      models,
      invalidEffort.model,
      invalidEffort.reasoningEffort,
    ),
  /已失效/,
);
const unset = reconcileCopilotThreadConfiguration(
  { ...response, reasoningEffort: null },
  models,
  'thread/resume',
);
assert.equal(unset.reasoningEffort, 'medium');
assert.equal(unset.threadConfiguration.reasoningEffort, null);
assert.match(unset.modelSelectionNotice!, /下一轮使用目录默认值/);
const noEffort = reconcileCopilotThreadConfiguration(
  { ...response, model: 'fixture:no-effort', reasoningEffort: null },
  models,
  'thread/resume',
);
assert.equal(noEffort.reasoningEffort, '');
assert.equal(noEffort.threadConfiguration.reasoningEffort, null);
console.log(
  'PASS server-confirmed Copilot thread configuration, provider boundary, no silent model/effort fallback; liveAccount=false',
);
