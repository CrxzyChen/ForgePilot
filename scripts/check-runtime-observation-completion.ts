import assert from 'node:assert/strict';
import { ProjectError } from '../studio/contracts/project.ts';
import { commandError } from '../studio/commands/command-result.ts';
import { linkRuntimeObservation } from '../studio/server/runtime-observation-completion.ts';

const observation = {
  observationId: 'observation:fixture',
  sessionId: 'session:fixture',
};
const links: string[] = [];
await linkRuntimeObservation(observation, (kind, id) => {
  links.push(`${kind}/${id}`);
});
assert.deepEqual(links, [
  'runtimeSessions/session:fixture',
  'observations/observation:fixture',
]);
for (const failureKind of ['runtimeSessions', 'observations']) {
  await assert.rejects(
    () =>
      linkRuntimeObservation(observation, (kind) => {
        if (kind === failureKind)
          throw new ProjectError('WORKSPACE_WRITE_BUSY', 'busy', {
            owner: 'fixture',
          });
      }),
    (error: unknown) => {
      assert(error instanceof ProjectError);
      const serialized = JSON.parse(JSON.stringify(commandError(error)));
      assert.equal(serialized.code, 'WORKSPACE_WRITE_BUSY');
      assert.equal(serialized.details.observationPersisted, true);
      assert.equal(serialized.details.completionLinkConfirmed, false);
      assert.equal(serialized.details.stage, 'completion-link');
      assert.equal(
        serialized.details.recovery.arguments.observationId,
        observation.observationId,
      );
      assert.equal(serialized.details.causeDetails.owner, 'fixture');
      return true;
    },
  );
}
const failure = new ProjectError('WORKSPACE_WRITE_BUSY', 'busy');
await assert.rejects(
  () =>
    linkRuntimeObservation({ sessionId: 'session:fixture' }, () => {
      throw failure;
    }),
  (error) => error === failure,
);
// A partially successful association must not repeat the earlier link or render.
const calls: string[] = [];
let observationAttempts = 0;
await linkRuntimeObservation(observation, (kind, id) => {
  calls.push(`${kind}/${id}`);
  if (kind === 'observations' && ++observationAttempts < 3)
    throw new ProjectError('WORKSPACE_WRITE_BUSY', 'transient contention');
});
assert.equal(
  calls.filter((entry) => entry.startsWith('runtimeSessions/')).length,
  1,
);
assert.equal(observationAttempts, 3);
assert(
  calls.every(
    (entry) =>
      entry.endsWith('/session:fixture') ||
      entry.endsWith('/observation:fixture'),
  ),
);
let attempts = 0;
await assert.rejects(
  () =>
    linkRuntimeObservation(observation, () => {
      attempts++;
      throw new ProjectError('WORKSPACE_WRITE_BUSY', 'persistent contention');
    }),
  (error: unknown) =>
    error instanceof ProjectError &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'completionLinkConfirmed' in error.details &&
    error.details.completionLinkConfirmed === false,
);
assert.equal(attempts, 3);
attempts = 0;
await assert.rejects(
  () =>
    linkRuntimeObservation(observation, () => {
      attempts++;
      throw new ProjectError('COMPLETION_RUN_STOPPED', 'owner stopped');
    }),
  (error: unknown) =>
    error instanceof ProjectError && error.code === 'COMPLETION_RUN_STOPPED',
);
assert.equal(attempts, 1);
console.log(
  JSON.stringify({
    passed: true,
    checks: [
      'successful-link-order',
      'both-link-failures-addressable',
      'original-error-and-details-preserved',
      'no-false-audit-success',
      'no-invented-observation',
      'transient-lock-retry-with-same-captured-owner',
      'successful-first-link-not-repeated',
      'persistent-contention-bounded-and-unconfirmed',
      'non-lock-failures-not-retried',
    ],
  }),
);
