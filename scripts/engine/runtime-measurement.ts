import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { NativeRuntimeClient } from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import type { createRuntimeFixture } from './runtime-fixture.ts';
import { processObservation } from './reference-machine.ts';

export const percentile = (values: number[], fraction: number) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1]!;
/** Sequential reference measurement; no window or input-visible claim. */
export async function measureRuntime(
  fixture: ReturnType<typeof createRuntimeFixture>,
  binary: string,
  output: string,
  batch: number,
  observed: boolean,
  repetition: number,
) {
  const client = new NativeRuntimeClient({
    executable: binary,
    projectRoot: fixture.root,
  });
  const session = await NativeProjectSession.open(fixture.root, binary, {
    client,
    observeSdkAccess: observed,
    observeTiming: observed,
  });
  const samples: NativeAdvance[] = [];
  let warm: ReturnType<typeof processObservation> | undefined;
  try {
    const frames = [...fixture.frames.slice(0, 120), ...fixture.frames];
    for (let tick = 0; tick < 720; tick += batch) {
      if (tick === 120) warm = processObservation(client.pid!);
      const result = await session.advance(frames.slice(tick, tick + batch));
      assert.equal(result.failure, null);
      assert.equal(result.next_tick, tick + batch);
      samples.push(result);
    }
    const final = processObservation(client.pid!);
    assert(warm);
    const timing = samples
      .flatMap((s) => s.timing?.records ?? [])
      .filter((r) => r.tick >= 120 && r.committed)
      .map((r) => r.elapsed_ms);
    assert.equal(timing.length, observed ? 600 : 0);
    const checkpoint = (await session.checkpoint()) as {
      tick: number;
      components: unknown[];
      state: {
        systems: Record<string, { updates: number; events: number }>;
        pending_events: unknown[];
      };
    };
    assert.equal(checkpoint.tick, 720);
    assert.equal(checkpoint.components.length, 2048);
    for (const state of Object.values(checkpoint.state.systems))
      assert.deepEqual(state, { updates: 720, events: 192 });
    assert.deepEqual(checkpoint.state.pending_events, []);
    const last = samples.at(-1)!;
    assert.deepEqual(last.work, {
      module_compilations: 16,
      module_instantiations: 16 * 720,
      system_calls: 16 * 720 + 12 * 16 * 16,
    });
    if (observed) {
      assert(last.world_work);
      assert.equal(last.world_work.full_world_snapshots, 0);
      assert.equal(last.sdk_access_work?.overflowed, false);
    } else {
      assert.equal(last.sdk_access_work, undefined);
      assert.equal(last.world_work, undefined);
    }
    const record = {
      batch,
      observed,
      repetition,
      stateHash: createHash('sha256')
        .update(JSON.stringify(checkpoint))
        .digest('hex'),
      timing,
      p95: observed ? percentile(timing, 0.95) : null,
      p99: observed ? percentile(timing, 0.99) : null,
      max: observed ? Math.max(...timing) : null,
      cpuMsPerTick: (final.cpuMs - warm.cpuMs) / 600,
      maxRssBytes: final.peakRssBytes,
      warmRssGrowthBytes: final.rssBytes - warm.rssBytes,
      work: last.work,
      worldWork: last.world_work,
      sdk: last.sdk_access_work,
      wire: client.work,
      raw: join(
        output,
        `measurement-${batch}-${observed}-${repetition}.json.gz`,
      ),
    };
    await session.close();
    assert.equal(client.residency.childProcesses, 0);
    assert.equal(client.residency.queuedRequests, 0);
    writeFileSync(
      record.raw,
      gzipSync(JSON.stringify({ record, samples, checkpoint, warm, final })),
    );
    return record;
  } finally {
    await session.close();
  }
}
