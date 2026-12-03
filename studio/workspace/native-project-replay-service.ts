import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import type { NativeUiCompilerBackendV2 } from '../compiler/native-ui-backend-v2.ts';
import { NativeProjectSession } from './project-session-service.ts';
import { prepareNativeReplayAdmission, assertNativeReplayAdmissionCurrent, NATIVE_REPLAY_LIMITS } from './native-replay-admission.ts';
export { parseNativeProjectReplay, NATIVE_REPLAY_LIMITS } from './native-replay-admission.ts';
const digest = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonical(item)]),
    );
  return value;
}

/** Explicit cold replay consumer; the native process executes the installed SDK.
 * Retains only bounded hashes, never full world history or solver checkpoints. */
export async function runNativeProjectReplay(
  root: string,
  executable: string,
  file: string,
  signal: AbortSignal,
  compilerBackend?: NativeUiCompilerBackendV2,
  prepared?: ReturnType<typeof prepareNativeReplayAdmission>,
) {
  signal.throwIfAborted();
  const admission = prepared ?? prepareNativeReplayAdmission(root, file, compilerBackend);
  const { source, definition, project, frames } = admission;
  const host = await NativeProjectSession.open(root, executable, {
    observe: false,
    render: false,
    seed: definition.seed,
    scene: definition.scene,
    signal,
    compilerBackend,
  });
  try {
    const initial = await host.observeNative([]);
    const hashes: Array<{
      tick: number;
      sha256: string;
      expected: string | null;
      matched: boolean | null;
    }> = [];
    const diagnostics: Array<{
      code: string;
      severity: string;
      message: string;
      file: string;
      tick: number;
      systemId?: string | null;
    }> = [];
    for (let tick = 0; tick < definition.ticks; tick++) {
      signal.throwIfAborted();
      const receipt = await host.advance([frames[tick]!]);
      if (
        receipt.failure ||
        receipt.persistence_yield ||
        receipt.next_tick !== tick + 1
      ) {
        diagnostics.push({
          code: receipt.failure?.code ?? 'NATIVE_REPLAY_BOUNDARY_UNAVAILABLE',
          severity: 'error',
          message:
            receipt.failure?.detail ??
            'Replay requires ordered single-world Ticks without persistence/scene boundaries.',
          file: receipt.failure?.source ?? file,
          tick: host.tick,
          systemId: receipt.failure?.system,
        });
        break;
      }
      const sha256 = digest(JSON.stringify(canonical(receipt.ticks[0])));
      const expected = definition.expectedHashes?.[tick] ?? null;
      hashes.push({
        tick: receipt.next_tick,
        sha256,
        expected,
        matched: expected === null ? null : sha256 === expected,
      });
      if (expected !== null && sha256 !== expected)
        diagnostics.push({
          code: 'NATIVE_REPLAY_HASH_MISMATCH',
          severity: 'error',
          message: `Committed Tick ${receipt.next_tick} differs from its recorded hash.`,
          file,
          tick: receipt.next_tick,
        });
    }
    signal.throwIfAborted();
    assertNativeReplayAdmissionCurrent(root, file, admission, compilerBackend);
    const report = {
      version: 'native-project-replay-result/1',
      backend: 'game-runtime',
      status: diagnostics.length ? 'failed' : 'completed',
      passed:
        definition.expectedHashes !== undefined &&
        diagnostics.length === 0 &&
        hashes.length === definition.ticks,
      comparison: definition.expectedHashes ? 'CHECKED' : 'NOT_RUN',
      qualification: 'NOT_EVALUATED',
      source: file,
      sourceSha256: digest(source),
      projectRevision: project.command.project_revision,
      executionRevision: initial.revision,
      sessionId: initial.session,
      seed: definition.seed,
      tick: host.tick,
      activeScene: project.scenePath,
      hashContract: 'native-committed-tick/1',
      hashes,
      diagnostics,
      limits: NATIVE_REPLAY_LIMITS,
      fullHistoryRetained: 0,
      solverCheckpoint: 'UNAVAILABLE_IN_THIS_REPLAY_CONTRACT',
    };
    const encoded = JSON.stringify(report, null, 2) + '\n';
    if (Buffer.byteLength(encoded) > NATIVE_REPLAY_LIMITS.reportBytes)
      throw new ProjectError(
        'NATIVE_REPLAY_REPORT_LIMIT',
        'Replay report exceeds 1 MiB.',
        { path: file },
      );
    const reportId = `native-replay:${digest(encoded)}`;
    const directory = join(root, '.aigame/local/native-replays');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, reportId.slice(14) + '.json'), encoded);
    return { ...report, reportId };
  } finally {
    await host.close();
  }
}
