import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const root = resolve('fixtures/r10/native-project');
const host = resolve(
  `target/debug/game-runtime${process.platform === 'win32' ? '.exe' : ''}`,
);
const session = await NativeProjectSession.open(root, host);
try {
  await assert.rejects(
    session.advance([
      [{ action: 'input:undeclared', phase: 'value', value: 1 }],
    ]),
    { code: 'SDK_INPUT_DECLARATION' },
  );
  await assert.rejects(
    session.advance([[{ action: 'input:move', phase: 'value', value: true }]]),
    { code: 'SDK_INPUT_DECLARATION' },
  );
  assert.equal(session.tick, 0);
  await assert.rejects(
    session.advance([
      [{ action: 'input:move', phase: 'value', value: Number.NaN }],
    ]),
    { code: 'NATIVE_LIFECYCLE_INPUT' },
  );
  const first = session.advance([
    [{ action: 'input:move', phase: 'value', value: 2 }],
    [],
  ]);
  const second = session.advance([[], []]);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.start_tick, 0);
  assert.equal(b.start_tick, 2);
  assert.equal(session.tick, 4);
  assert.equal(a.sequence, 0);
  assert.equal(b.sequence, 1);
  const saved = await session.checkpoint();
  await session.advance([[], []]);
  assert.equal(session.tick, 6);
  await session.restore(saved);
  assert.equal(session.tick, 4);
  const resumed = await session.advance([[], []]);
  assert.equal(resumed.sequence, 0);
  assert.notEqual(resumed.session, a.session);
  const snapshot = (await session.checkpoint()) as {
    components: Array<[unknown, { value: { x: number } }]>;
  };
  assert.equal(snapshot.components[0]![1].value.x, 12);
  const pending = session.advance([[]]);
  const rejected = assert.rejects(pending);
  await session.close();
  await rejected;
  await assert.rejects(session.advance([[]]), {
    code: 'NATIVE_LIFECYCLE_CLOSED',
  });
} finally {
  await session.close();
}
const cli = spawnSync(
  process.execPath,
  ['scripts/projectctl.ts', 'native-run', root, '9'],
  { encoding: 'utf8', timeout: 20_000 },
);
assert.equal(cli.status, 0, cli.stderr);
assert.equal(JSON.parse(cli.stdout).checkpoint.tick, 9);
console.log(
  'PASS native lifecycle: queued Tick/sequence assignment, checkpoint/restore, new identity, close and projectctl native-run',
);
