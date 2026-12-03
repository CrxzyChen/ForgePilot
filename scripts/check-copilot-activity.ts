import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activityText, projectActivity, reduceFeedback } from '../studio/electron/copilot-activity.ts';
let state = reduceFeedback(
  undefined,
  'item/started',
  {
    item: {
      id: 'tool:one',
      type: 'mcpToolCall',
      server: 'engine',
      tool: 'runtime.capture',
      arguments: { secret: 'never-show' },
    },
  },
  100,
);
let ordered = reduceFeedback(
  undefined,
  'item/agentMessage/delta',
  { itemId: 'message:1', delta: '开始' },
  1,
);
ordered = reduceFeedback(
  ordered,
  'item/started',
  { item: { id: 'tool:1', type: 'commandExecution', command: 'test' } },
  2,
);
ordered = reduceFeedback(
  ordered,
  'item/agentMessage/delta',
  { itemId: 'message:2', delta: '完成' },
  3,
);
ordered = reduceFeedback(
  ordered,
  'item/completed',
  { item: { id: 'message:1', type: 'agentMessage', text: '开始检查' } },
  4,
);
assert.deepEqual(
  ordered.timeline?.map((entry) => entry.id),
  ['message:1', 'tool:1', 'message:2'],
);
assert.equal(ordered.timeline?.[0].text, '开始检查');
const copilot = readFileSync(
  new URL(
    '../studio/electron/renderer/features/copilot/CopilotPanel.tsx',
    import.meta.url,
  ),
  'utf8',
);
assert(copilot.includes('codex.activeTurn.feedback.timeline.map'));
assert(copilot.includes('<div className="copilot-composer">'));
assert(
  !copilot
    .slice(copilot.indexOf('<div className="copilot-composer">'))
    .split('</textarea>')[0]
    .includes('<CopilotExecutionStatus'),
);
assert.equal(state.items[0].label, 'engine.runtime.capture');
assert(!JSON.stringify(state).includes('never-show'));
state = reduceFeedback(
  state,
  'item/mcpToolCall/progress',
  { itemId: 'tool:one', message: 'GPU ready' },
  200,
);
assert.match(state.items[0].detail, /GPU ready/);
state = reduceFeedback(
  state,
  'item/completed',
  {
    item: {
      id: 'tool:one',
      type: 'mcpToolCall',
      server: 'engine',
      tool: 'runtime.capture',
      status: 'failed',
      error: { token: 'never-show' },
    },
  },
  300,
);
assert.equal(state.items.length, 1);
assert.equal(state.items[0].startedAt, 100);
assert.equal(state.items[0].status, 'failed');
state = reduceFeedback(
  state,
  'item/started',
  {
    item: {
      id: 'cmd:one',
      type: 'commandExecution',
      command: 'npm test',
      status: 'inProgress',
    },
  },
  400,
);
state = reduceFeedback(
  state,
  'item/commandExecution/outputDelta',
  { itemId: 'cmd:one', delta: 'ok\n'.repeat(5000) },
  500,
);
assert(state.items[1].detail.length <= 6000);
state = reduceFeedback(state, 'turn/completed', {}, 600);
assert.equal(state.items[1].status, 'ended');
assert.equal(
  projectActivity({ id: 'private', type: 'reasoning', content: ['hidden'] }, 0),
  null,
);
assert(
  !activityText(
    'api_key=secret-value Bearer private-token sk-private-key',
  ).includes('secret-value'),
);
console.log(
  'Copilot activity projection passed: lifecycle, progress, failure, bounds, redaction, no private reasoning',
);
const capability = readFileSync(
  new URL('../studio/contracts/component-definitions.ts', import.meta.url),
  'utf8',
);
assert.match(capability, /name: 'rotation',[\s\S]{0,100}unit: 'degrees'/);
