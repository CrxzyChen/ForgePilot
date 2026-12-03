import type { NativeAudioSnapshot } from '../contracts/session-data.ts';
import type { NativeAudioRow } from '../contracts/session-data.ts';
import type { RuntimeSessionSummary } from './workspace-types.ts';

type LegacyRuntime = Omit<RuntimeSessionSummary, 'nativeAudioSnapshot'> & { nativeAudioSnapshot?: NativeAudioSnapshot };

export type NativeAudioPublication =
  | { kind: 'replace'; snapshot: NativeAudioSnapshot | undefined }
  | {
      kind: 'reuse' | 'delta';
      baseSequence: number;
      snapshot: Omit<NativeAudioSnapshot, 'payload'>;
      voices?: NativeAudioRow[];
    };

/** Subscriber-local state; cold subscriptions always receive a complete baseline. */
export class NativeAudioPublicationEncoder {
  #previous:
    | { snapshot: NativeAudioSnapshot; generation?: number; sequence?: number }
    | undefined;
  encode(runtime: LegacyRuntime): NativeAudioPublication | undefined {
    const snapshot = runtime.nativeAudioSnapshot,
      previous = this.#previous;
    this.#previous = snapshot
      ? { snapshot, generation: runtime.generation, sequence: runtime.sequence }
      : undefined;
    if (!snapshot && !previous) return undefined;
    if (
      !snapshot ||
      !previous ||
      snapshot.session !== previous.snapshot.session ||
      snapshot.revision !== previous.snapshot.revision ||
      runtime.generation !== previous.generation ||
      runtime.sequence === undefined ||
      previous.sequence === undefined ||
      runtime.sequence <= previous.sequence ||
      snapshot.payload.source !== previous.snapshot.payload.source ||
      snapshot.payload.resources !== previous.snapshot.payload.resources
    )
      return { kind: 'replace', snapshot: structuredClone(snapshot) };
    const { payload, ...identity } = snapshot;
    const common = {
      baseSequence: previous.sequence,
      snapshot: structuredClone(identity),
    };
    if (payload === previous.snapshot.payload)
      return { kind: 'reuse', ...common };
    const old = new Map(
      previous.snapshot.payload.voices.map((voice) => [voice.id, voice]),
    );
    return {
      kind: 'delta',
      ...common,
      voices: structuredClone(
        payload.voices.filter((voice) => old.get(voice.id) !== voice),
      ),
    };
  }
}

export function applyNativeAudioPublication(
  previous: LegacyRuntime | undefined,
  runtime: LegacyRuntime,
  update: NativeAudioPublication,
): NativeAudioSnapshot | undefined {
  const snapshot = update.snapshot;
  if (
    snapshot &&
    (snapshot.session !== runtime.sessionId ||
      snapshot.revision !== runtime.executionRevision ||
      snapshot.tick !== runtime.tick)
  )
    throw Error('RUNTIME_AUDIO_IDENTITY');
  if (update.kind === 'replace') return update.snapshot;
  const base = previous?.nativeAudioSnapshot;
  if (
    !snapshot ||
    !base ||
    previous?.generation !== runtime.generation ||
    previous.sequence !== update.baseSequence ||
    runtime.sequence === undefined ||
    runtime.sequence <= update.baseSequence ||
    base.session !== snapshot.session ||
    base.revision !== snapshot.revision
  )
    throw Error('RUNTIME_AUDIO_BASE_MISMATCH');
  if (update.kind === 'reuse') return { ...snapshot, payload: base.payload };
  if (!Array.isArray(update.voices) || update.voices.length > 128)
    throw Error('RUNTIME_AUDIO_DELTA');
  const changed = new Map(update.voices.map((voice) => [voice.id, voice]));
  const ids = new Set(base.payload.voices.map((voice) => voice.id));
  if (
    changed.size !== update.voices.length ||
    [...changed.keys()].some((id) => !ids.has(id))
  )
    throw Error('RUNTIME_AUDIO_DELTA');
  return {
    ...snapshot,
    payload: {
      ...base.payload,
      voices: base.payload.voices.map(
        (voice) => changed.get(voice.id) ?? voice,
      ),
    },
  };
}
