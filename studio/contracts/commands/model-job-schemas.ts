import type { ModelJobCommand } from './model-jobs.ts';

const idSchema = {
  type: 'object',
  properties: { id: { type: 'string', pattern: '^model-job:[a-f0-9]{64}$' } },
  required: ['id'],
  additionalProperties: false,
};
export const MODEL_JOB_TOOLS = [
  {
    name: 'model.build.start',
    annotations: { readOnlyHint: false, destructiveHint: false },
    description:
      'Start a headless model build with a source hash and idempotency key. Returns a task, not a published game resource.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        expectedSourceHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        idempotencyKey: { type: 'string', minLength: 1, maxLength: 160 },
      },
      required: ['path', 'expectedSourceHash', 'idempotencyKey'],
      additionalProperties: false,
    },
  },
  {
    name: 'model.build.status',
    annotations: { readOnlyHint: true, destructiveHint: false },
    description:
      'Read and reconcile a persistent model build task. A live remote owner is never restarted.',
    inputSchema: idSchema,
  },
  {
    name: 'model.build.cancel',
    annotations: { readOnlyHint: false, destructiveHint: false },
    description:
      'Persist a cancellation request for the exact build task, including tasks owned by another process. A non-null ownerPid means shutdown is not yet acknowledged; do not resume until it clears or the owner exits.',
    inputSchema: idSchema,
  },
  {
    name: 'model.build.resume',
    annotations: { readOnlyHint: false, destructiveHint: false },
    description:
      'Resume a terminal/interrupted task only against its original source revision.',
    inputSchema: idSchema,
  },
  {
    name: 'model.build.result',
    annotations: { readOnlyHint: true, destructiveHint: false },
    description:
      'Read a current, verified artifact summary. Does not publish a resource or return raw mesh buffers.',
    inputSchema: idSchema,
  },
] as const;
export const MODEL_JOB_COMMANDS: ModelJobCommand[] = MODEL_JOB_TOOLS.map(
  (tool) => tool.name,
);
