import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

assert.equal(
  typeof global.gc,
  'function',
  'Run with --expose-gc; this is a reference-retention assertion, not memory qualification.',
);
const base = resolve('artifacts/r10-native-session-retention-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const project = join(output, 'project');
createNativeAccessFixture(project);
const sessions: NativeProjectSession[] = [];
const references: WeakRef<object>[] = [];
async function capture(session: NativeProjectSession) {
  const checkpoint = (await session.checkpoint()) as object;
  return new WeakRef(checkpoint);
}
for (let repetition = 0; repetition < 3; repetition++) {
  const session = await NativeProjectSession.open(
    project,
    resolve('target/release/game-runtime.exe'),
    { observe: true },
  );
  await session.advance([[]]);
  references.push(await capture(session));
  await session.close();
  sessions.push(session);
}
for (let attempt = 0; attempt < 5; attempt++) {
  await setImmediate();
  global.gc!();
}
await setImmediate();
assert(
  references.every((reference) => reference.deref() === undefined),
  'Closed retained session still owns a checkpoint result',
);
assert.equal(sessions.length, 3);
assert(sessions.every((session) => session.observationWork === null));
const sources = [
  'studio/runtime-host/native-project-session.ts',
  'scripts/check-r10-native-session-retention.ts',
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Three live closed wrappers do not retain discarded checkpoint results; forced GC is for reference liveness only',
      hashes: Object.fromEntries(
        sources.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS closed session checkpoint retention', output);
