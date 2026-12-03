import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import type { NativeInput } from '../contracts/session-data.ts';
import { runtimeProjectRevision } from './runtime-input-log.ts';

export const NATIVE_INPUT_RECORDING_LIMITS = Object.freeze({
  ticks: 3600,
  inputs: 4096,
  bytes: 4 * 1024 * 1024,
});
const PREFIX = 'native-input-log:';
const digest = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
export type NativeInputLog = {
  version: 'native-input-log/1';
  projectRevision: string;
  recipe: {
    version: 'native-project-replay/1';
    scene: string;
    seed: number;
    ticks: number;
    inputs: Array<NativeInput & { tick: number }>;
  };
};

/** Explicit bounded semantic-input consumer. No filesystem or full world reads
 * occur while committing Ticks. Overflow discards recording, not simulation. */
export class NativeInputRecording {
  readonly #sourceRevision: string;
  readonly #inputs: Array<NativeInput & { tick: number }> = [];
  #tick = 0;
  #bytes = 0;
  #unavailable: string | null = null;
  constructor(sourceRevision: string) {
    this.#sourceRevision = sourceRevision;
  }
  invalidate(reason: string) {
    this.#unavailable ??= reason;
    this.#inputs.length = 0;
    this.#bytes = 0;
  }
  commit(firstTick: number, frames: NativeInput[][], committed: number) {
    if (this.#unavailable) return;
    if (
      firstTick !== this.#tick ||
      committed < 0 ||
      committed > frames.length
    ) {
      this.invalidate('DISCONTINUOUS_TICKS');
      return;
    }
    if (this.#tick + committed > NATIVE_INPUT_RECORDING_LIMITS.ticks) {
      this.invalidate('TICK_LIMIT');
      return;
    }
    for (let i = 0; i < committed; i++)
      for (const input of frames[i]!) {
        const row = { tick: firstTick + i, ...structuredClone(input) };
        const bytes = Buffer.byteLength(JSON.stringify(row));
        if (
          this.#inputs.length >= NATIVE_INPUT_RECORDING_LIMITS.inputs ||
          this.#bytes + bytes > NATIVE_INPUT_RECORDING_LIMITS.bytes
        ) {
          this.invalidate('INPUT_LIMIT');
          return;
        }
        this.#inputs.push(row);
        this.#bytes += bytes;
      }
    this.#tick += committed;
  }
  summary() {
    return {
      version: 'native-input-recording/1' as const,
      status: this.#unavailable ? 'unavailable' : 'recording',
      reason: this.#unavailable,
      tick: this.#tick,
      inputs: this.#inputs.length,
      inputBytes: this.#bytes,
      fullHistoryRetained: 0,
      limits: NATIVE_INPUT_RECORDING_LIMITS,
    };
  }
  export(root: string, scene: string, seed: number, expectedTick: number) {
    if (this.#unavailable || expectedTick !== this.#tick || this.#tick < 1)
      throw new ProjectError(
        'NATIVE_INPUT_LOG_UNAVAILABLE',
        'Complete native recording is unavailable.',
        this.summary(),
      );
    if (runtimeProjectRevision(root) !== this.#sourceRevision)
      throw new ProjectError(
        'NATIVE_INPUT_LOG_REVISION_CONFLICT',
        'Project changed since recording started.',
      );
    const log: NativeInputLog = {
      version: 'native-input-log/1',
      projectRevision: this.#sourceRevision,
      recipe: {
        version: 'native-project-replay/1',
        scene,
        seed,
        ticks: this.#tick,
        inputs: structuredClone(this.#inputs),
      },
    };
    const bytes = JSON.stringify(log, null, 2) + '\n';
    if (Buffer.byteLength(bytes) > NATIVE_INPUT_RECORDING_LIMITS.bytes)
      throw new ProjectError(
        'NATIVE_INPUT_LOG_LIMIT',
        'Encoded native input log exceeds 4 MiB.',
      );
    const inputLogId = PREFIX + digest(bytes),
      directory = join(root, '.aigame/local/native-input-logs');
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, inputLogId.slice(PREFIX.length) + '.json'),
      bytes,
    );
    return {
      version: log.version,
      inputLogId,
      projectRevision: log.projectRevision,
      ticks: this.#tick,
      inputs: this.#inputs.length,
      bytes: Buffer.byteLength(bytes),
      replayTool: { name: 'replay.run', arguments: { inputLogId } },
      comparison: 'NOT_RUN',
      qualification: 'NOT_EVALUATED',
      fullHistoryRetained: 0,
    };
  }
}
export function readNativeInputLog(root: string, id: string) {
  if (!/^native-input-log:[a-f0-9]{64}$/u.test(id))
    throw new ProjectError(
      'NATIVE_INPUT_LOG_ID_INVALID',
      'Expected a native input log content ID.',
    );
  const path = join(
    root,
    '.aigame/local/native-input-logs',
    id.slice(PREFIX.length) + '.json',
  );
  let bytes: Buffer;
  try {
    if (statSync(path).size > NATIVE_INPUT_RECORDING_LIMITS.bytes)
      throw Error('limit');
    bytes = readFileSync(path);
  } catch {
    throw new ProjectError(
      'NATIVE_INPUT_LOG_MISSING',
      'Native input log is missing or exceeds its limit.',
    );
  }
  if (
    bytes.length > NATIVE_INPUT_RECORDING_LIMITS.bytes ||
    PREFIX + digest(bytes) !== id
  )
    throw new ProjectError(
      'NATIVE_INPUT_LOG_TAMPERED',
      'Native input log bytes do not match their ID.',
    );
  let log: NativeInputLog;
  try {
    log = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new ProjectError(
      'NATIVE_INPUT_LOG_TAMPERED',
      'Native input log is invalid JSON.',
    );
  }
  if (
    !log ||
    log.version !== 'native-input-log/1' ||
    typeof log.projectRevision !== 'string' ||
    Object.keys(log).sort().join(',') !== 'projectRevision,recipe,version'
  )
    throw new ProjectError(
      'NATIVE_INPUT_LOG_TAMPERED',
      'Unknown native input log contract.',
    );
  if (runtimeProjectRevision(root) !== log.projectRevision)
    throw new ProjectError(
      'NATIVE_INPUT_LOG_REVISION_CONFLICT',
      'Project changed; recorded input is not current evidence.',
    );
  return { log, bytes, path };
}
