import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';
import { historyCommands } from '../studio/commands/domains/history.ts';
import { modelJobCommands } from '../studio/commands/domains/model-jobs.ts';
import { changeCommands } from '../studio/commands/domains/changesets.ts';
import { assetCommands } from '../studio/commands/domains/asset-jobs.ts';
import { MODEL_JOB_TOOLS } from '../studio/contracts/commands/model-job-schemas.ts';

const frozen = JSON.parse(
  readFileSync('docs/refactoring/ROUND-09-MODULE-BASELINE.json', 'utf8'),
).commands;
assert.equal(existsSync('studio/animation/animation-commands.ts'), false);
const ordered = (values) => [...values].sort((a, b) => a.localeCompare(b));
assert.deepEqual(
  ordered(animationQueries.commands),
  ordered(frozen.animationQueries),
);
assert.deepEqual(ordered(historyCommands.commands), ordered(frozen.history));
assert.deepEqual(ordered(modelJobCommands.commands), ordered(frozen.modelJobs));
assert.deepEqual(ordered(changeCommands.commands), ordered(frozen.changesets));
assert.deepEqual(ordered(assetCommands.commands), ordered(frozen.assetJobs));
assert.deepEqual(
  ordered(MODEL_JOB_TOOLS.map((tool) => tool.name)),
  ordered(frozen.modelJobs),
);
assert.equal(existsSync('studio/model/model-job-commands.ts'), false);
for (const command of [
  'constructor',
  '__proto__',
  'model.build.unregistered',
]) {
  assert.equal(modelJobCommands.has(command), false);
  assert.throws(
    () => modelJobCommands.execute(command, {}, {}),
    /STUDIO_COMMAND_UNKNOWN/,
  );
}
const output = mkdtempSync(resolve('artifacts/r9-command-domains-'));
const absent = join(output, 'must-not-create');
let historyCalls = [];
const history = {
  undo: () => historyCalls.push('undo'),
  redo: () => historyCalls.push('redo'),
};
for (const command of historyCommands.commands) {
  for (const input of [null, [], 'invalid', { transactionId: 'unowned' }])
    assert.throws(
      () => historyCommands.execute(command, input, history),
      (error) => error.code === 'WORKSPACE_HISTORY_ARGUMENT',
    );
  assert.equal(historyCalls.length, 0);
  historyCommands.execute(command, {}, history);
  assert.deepEqual(historyCalls, [command.slice('history.'.length)]);
  historyCalls = [];
}
for (const command of modelJobCommands.commands) {
  const input =
    command === 'model.build.start'
      ? {
          path: 'models/shape.model.json',
          expectedSourceHash: 'a'.repeat(64),
          idempotencyKey: 'start',
        }
      : { id: 'model-job:' + 'a'.repeat(64) };
  for (const invalid of [
    null,
    [],
    {},
    { ...input, completionRunId: 'injected' },
  ])
    assert.throws(
      () => modelJobCommands.execute(command, invalid, { projectRoot: absent }),
      (error) => error.diagnostic?.code === 'MODEL_JOB_ARGUMENT',
    );
}
assert.equal(
  existsSync(absent),
  false,
  'Rejected arguments must not allocate task state',
);
const files = [
  'studio/commands/domains/animation-queries.ts',
  'studio/animation/animation-query-schemas.ts',
  'studio/commands/registry.ts',
  'studio/commands/domains/history.ts',
  'studio/commands/domains/model-jobs.ts',
  'studio/commands/domains/changesets.ts',
  'studio/commands/domains/asset-jobs.ts',
  'studio/server/change-command-adapter.ts',
  'studio/contracts/commands/model-job-schemas.ts',
  'studio/workspace/studio-command-registry.ts',
  'studio/model/model-authoring-service.ts',
  'studio/server/engine-mcp-server.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      partial: true,
      domains: [
        'history',
        'modelJobs',
        'changesets',
        'assetJobs',
        'animationQueries',
      ],
      commandCount: 72,
      rejectedBeforeStateAllocation: true,
      source: Object.fromEntries(
        files.map((file) => [
          file,
          createHash('sha256').update(readFileSync(file)).digest('hex'),
        ]),
      ),
      node: process.version,
      platform: process.platform,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    { passed: true, partial: true, commandCount: 72, output },
    null,
    2,
  ),
);
