import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const output = resolve(process.argv[2]!);
const launch = JSON.parse(readFileSync(join(output, 'launch.json'), 'utf8'));
const rows = readFileSync(join(output, 'stderr.txt'), 'utf8')
  .trim()
  .split(/\r?\n/)
  .filter((line) => line.startsWith('{'))
  .map((line) => JSON.parse(line));
const observations = rows.filter(
  (row) => row.kind === 'native-debug-observation/1',
);
const steps = observations.filter(
  (row) => row.reason === 'control' && row.control.operation === 'step',
);
assert.equal(steps.length, 2);
assert.ok(steps.every((row) => row.control.accepted && row.paused));
assert.equal(steps[1].tick, steps[0].tick + 1);
const pause = observations.find(
  (row) => row.control?.operation === 'toggle_pause',
);
assert.ok(pause.control.accepted && pause.paused);
assert.ok(steps[0].tick === pause.tick || steps[0].tick === pause.tick + 1);
const done = observations.find((row) => row.reason === 'cancel-completed');
assert.ok(done);
assert.equal(done.tick, steps[1].tick + 1);
assert.equal(done.cancel.status, 'completed');
assert.equal(done.cancel.inFlight, false);
assert.equal(done.pendingInputs, 0);
const audit = done.inputAudit;
for (const key of ['accepted', 'submitted', 'applied'])
  assert.equal(audit[key], 2);
for (const key of ['rejected', 'cancelled', 'truncatedEvents'])
  assert.equal(audit[key], 0);
for (const stage of ['accepted', 'submitted', 'applied']) {
  const events = audit.events.filter(
    (e: { stage: string }) => e.stage === stage,
  );
  assert.deepEqual(
    events.map((e: { sequence: number }) => e.sequence),
    [1, 2],
  );
  if (stage === 'accepted')
    assert.deepEqual(
      events.map((e: { value: number }) => e.value),
      [1, 0],
    );
  if (stage === 'applied')
    assert.ok(
      events.every((e: { tick: number }) => e.tick === steps[0].tick + 1),
    );
}
const keys = rows.filter(
  (row) => row.kind === 'native-debug-key/1' && row.physicalKey === 'KeyD',
);
assert.deepEqual(
  keys.map((row) => [row.action, row.pressed]),
  [
    ['input:move', true],
    ['input:move', false],
  ],
);
const actor = (row: typeof done) =>
  row.presentation.payload.drawables.find(
    (d: { objectId: string }) => d.objectId === 'fixture:object-0',
  );
assert.deepEqual(actor(pause).transform2d.position, [0, 0]);
assert.deepEqual(actor(steps[1]).transform2d.position, [2, 0]);
assert.deepEqual(actor(done).transform2d.position, [2, 0]);
assert.equal(
  JSON.parse(readFileSync(join(output, 'exit.json'), 'utf8')).code,
  0,
);
const files = [
  launch.binary,
  'crates/player/src/main.rs',
  'crates/player/src/native_input_audit.rs',
  'crates/player/src/native_player_worker.rs',
  'docs/testing/R10-NATIVE-OS-INPUT-v2.json',
  'scripts/prepare-r10-native-os-input.ts',
  'scripts/run-r10-native-os-input.ts',
  'scripts/check-r10-native-os-input.ts',
  ...['stderr.txt', 'exit.json', 'cancelled-window.png', 'launch.json'].map(
    (p) => join(output, p),
  ),
  ...[
    'scripts/work.ts',
    'scripts/movement.ts',
    'scripts/runtime.json',
    'scenes/main.game.json',
    'input/actions.json',
  ].map((p) => join(launch.project, p)),
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      repetitions: 1,
      scope:
        'One actual Windows letter-key/pause/two-step/cancel/close journey; not all P59-03 cases or latency qualification',
      inputs: 2,
      stepTicks: steps.map((row) => row.tick),
      finalTick: done.tick,
      actorPosition: actor(done).transform2d.position,
      cancellation: done.cancel,
      visualReview:
        'Actual window displayed an 80px square shifted right by one square width after a +2 world-unit move; cancellation title and retained final frame inspected via computer-use.',
      hashes: Object.fromEntries(
        files.map((p) => [
          p,
          createHash('sha256').update(readFileSync(p)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS OS letter-key journey: ${output}`);
