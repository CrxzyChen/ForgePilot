import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { prepareNativeSessionDefinition } from '../studio/compiler/native-project-loader.ts';
import { validNativeSdkSpatialWork } from '../studio/runtime-host/native-sdk-spatial-work.ts';

const base = resolve('artifacts/r10-native-sdk-spatial-wire-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const files = [];
const projects = [false, true].map((fail) => {
  const project = join(output, fail ? 'failure' : 'ordinary');
  files.push(
    ...createNativeAccessFixture(project).map((p) => join(project, p)),
  );
  const manifest = join(project, 'scripts/runtime.json');
  const config = JSON.parse(readFileSync(manifest, 'utf8'));
  config.version = 'game-project/6';
  writeFileSync(manifest, JSON.stringify(config));
  writeFileSync(
    join(project, 'scripts/work.ts'),
    `export const update={onFixedUpdate(ctx){
    const q={kind:'nearest',point:[0,0,0],radius:10,limit:2};
    ctx.querySpatialSnapshot(q);ctx.querySpatialSnapshot(q);
    try{ctx.querySpatialSnapshot({...q,limit:0});throw Error('accepted invalid query')}
    catch(e){if(e.code!=='SDK_SPATIAL_QUERY_LIMIT')throw e}
    if(${fail}&&ctx.tick===1)throw Error('spatial failure fixture');
  }};`,
  );
  return { project, fail };
});
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const paths = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...files,
    binary,
    'scripts/check-r10-native-sdk-spatial-wire.mjs',
    'docs/testing/R10-NATIVE-SDK-SPATIAL-WIRE-v1.json',
  ]),
];
const hashes = Object.fromEntries(paths.map((p) => [p, hash(p)]));
const expected = (n) => ({
  version: 'native-sdk-spatial-counters/1',
  query_spatial_snapshot: n,
  overflowed: false,
});
const rows = [];
let status = 'FAIL',
  error;
try {
  assert(validNativeSdkSpatialWork(undefined, false));
  assert(validNativeSdkSpatialWork(expected(0), true));
  assert(!validNativeSdkSpatialWork(expected(0), false));
  for (const bad of [
    undefined,
    null,
    [],
    {},
    { ...expected(1), extra: 1 },
    { ...expected(1), version: 'unknown' },
    { ...expected(1), overflowed: true },
    ...[-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1, '1'].map((n) => ({
      ...expected(n),
    })),
  ])
    assert(!validNativeSdkSpatialWork(bad, true));
  for (let repetition = 0; repetition < 3; repetition++)
    for (const kind of ['direct', 'worker'])
      for (const { project, fail } of projects)
        for (const enabled of [false, true]) {
          const session = await (
            kind === 'direct' ? NativeProjectSession : NativeSessionHost
          ).open(project, binary, {
            observeSdkSpatial: enabled,
            observeSdkAccess: repetition === 2,
          });
          try {
            const frames = Array.from({ length: 8 }, () => []);
            const first =
              repetition !== 1
                ? await session.advance(frames)
                : kind === 'worker'
                  ? await session.advanceSummary(frames)
                  : (await session.advanceForHost(frames)).summary;
            assert.equal(first.next_tick, fail ? 1 : 8);
            assert.equal(!!first.failure, fail);
            assert.deepEqual(
              first.sdk_spatial_work,
              enabled ? expected(fail ? 6 : 24) : undefined,
            );
            if (repetition === 2) {
              assert.equal(
                first.sdk_access_work.version,
                'native-sdk-access-counters/1',
              );
              assert.equal(first.sdk_access_work.read_field, 0);
              assert.equal(first.sdk_access_work.write_field, 0);
            } else assert.equal(first.sdk_access_work, undefined);
            const saved = await session.checkpoint();
            await session.restore(saved);
            const resumed = await session.advance([[]]);
            assert.deepEqual(
              resumed.sdk_spatial_work,
              enabled ? expected(3) : undefined,
            );
            rows.push({
              repetition,
              kind,
              fail,
              enabled,
              summary: repetition === 1,
              accessSelected: repetition === 2,
              first: first.sdk_spatial_work,
              resumed: resumed.sdk_spatial_work,
              nextTick: first.next_tick,
            });
          } finally {
            await session.close();
          }
        }
  const project = projects[0].project;
  const client = new NativeRuntimeClient({
    projectRoot: project,
    executable: binary,
  });
  try {
    const open = await client.request({
      ...prepareNativeSessionDefinition(project).command,
      observe_sdk_spatial: true,
    });
    const request = {
      protocol: 'native-session/6',
      session: open.session,
      revision: open.revision,
      sequence: 0,
      expected_tick: 0,
      ticks: 1,
      inputs: [[]],
    };
    const first = await client.request({ op: 'advance', request });
    assert.deepEqual(first.sdk_spatial_work, expected(3));
    assert.deepEqual(await client.request({ op: 'advance', request }), first);
    rows.push({ kind: 'wire-retry', counters: first.sdk_spatial_work });
  } finally {
    await client.dispose();
  }
  class CorruptClient extends NativeRuntimeClient {
    async request(command, ...args) {
      const result = await super.request(command, ...args);
      if (command.op === 'advance')
        result.sdk_spatial_work.query_spatial_snapshot = -1;
      return result;
    }
  }
  const corrupt = new CorruptClient({
    projectRoot: project,
    executable: binary,
  });
  const session = await NativeProjectSession.open(project, binary, {
    client: corrupt,
    observeSdkSpatial: true,
  });
  try {
    await assert.rejects(session.advance([[]]), {
      code: 'NATIVE_LIFECYCLE_RESPONSE',
    });
    rows.push({ kind: 'corrupt-rejected', code: 'NATIVE_LIFECYCLE_RESPONSE' });
  } finally {
    await session.close();
  }
  for (const [p, h] of Object.entries(hashes)) assert.equal(hash(p), h, p);
  status = 'PASS';
} catch (cause) {
  error = String(cause);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    { status, error, qualification: 'NOT_RUN', rows, hashes },
    null,
    2,
  ),
);
console.log(JSON.stringify({ status, output, error, rows: rows.length }));
process.exitCode = status === 'PASS' ? 0 : 1;
