import { setImmediate as turn } from 'node:timers/promises';
import { subscribeRuntimePublications } from '../studio/workspace/runtime-publication-subscription.ts';
import type { RuntimePublication } from '../studio/workspace/native-runtime-publication.ts';
import { RuntimePublicationEncoder, applyRuntimePublication } from '../studio/workspace/native-runtime-publication.ts';
import type { RuntimeSessionSummary } from '../studio/workspace/workspace-types.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeAudioEncoder, NativeAudioDecoder } from '../studio/presentation/native-audio-bridge.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const fixtures = resolve(
  process.argv[2] ?? 'artifacts/r10-native-audio-project-v1/run-BWam5e',
);
const binary = resolve('target/debug/game-runtime.exe');
const base = resolve('artifacts/r10-native-audio-bridge-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const paths = new Set([
  ...nativeRuntimeEvidenceSources(),
  binary,
  'scripts/check-r10-native-audio-bridge.ts',
  'studio/workspace/workspace-types.ts',
]);
function collect(root: string) {
  for (const item of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, item.name);
    if (item.isDirectory()) collect(path);
    else if (item.isFile()) paths.add(path);
  }
}
for (const preset of ['empty-2d', 'empty-3d', 'empty'])
  collect(join(fixtures, preset));
const hash = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const hashes = Object.fromEntries([...paths].map((path) => [path, hash(path)]));
writeFileSync(join(output, 'inputs.json'), JSON.stringify(hashes, null, 2));
const cases = [];
for (const preset of ['empty-2d', 'empty-3d', 'empty']) {
  const root = join(fixtures, preset);
  const options = {
    render: true,
    componentObservation: 'presentation-components/3' as const,
  };
  for (let lease = 0; lease < 2; lease++) {
    const direct = await NativeProjectSession.open(root, binary, options);
    const host = await NativeSessionHost.open(root, binary, options);
    try {
      let sequence = 0, generation = 0;
      const summary = (): RuntimeSessionSummary => {
        const audio = host.audioSnapshot()!;
        return {
          status: 'running',
          sessionId: audio.session as `session:${string}`,
          executionRevision: audio.revision,
          generation,
          sequence: sequence++,
          tick: audio.tick,
          seed: 0,
          stateHash: null,
          durationMs: null,
          nativeAudioSnapshot: audio,
          renderSnapshot: host.renderSnapshot(generation, sequence - 1),
        };
      };
      const publication = new RuntimePublicationEncoder();
      const initialPublication = publication.encode(summary());
      assert.equal(initialPublication.version, 'runtime-publication/2');
      assert(!('nativeAudioSnapshot' in initialPublication.runtime));
      let published = applyRuntimePublication(
        undefined,
        structuredClone(initialPublication),
      );
      const publishedSource = published.nativeAudioSnapshot!.payload.source;
      const first = direct.audioSnapshot()!;
      assert.deepEqual(host.audioSnapshot()!.payload, first.payload);
      assert.deepEqual(host.audioWork, { comparedVoices: 0, sentVoices: 1 });
      const encoder = new NativeAudioEncoder(),
        decoder = new NativeAudioDecoder();
      const reset = encoder.encode(first)!;
      decoder.apply(structuredClone(reset), first);
      assert.deepEqual(decoder.payload, first.payload);
      assert.throws(() => decoder.apply(structuredClone(reset), first));
      const before = decoder.payload!;
      const hostBefore = host.audioSnapshot()!.payload;
      const renderBefore = host.renderSnapshot(0, 0)!.payload;
      await direct.advance([[]]);
      await host.advanceSummary([[]]);
      const played = direct.audioSnapshot()!;
      const changedPublication = publication.encode(summary());
      assert.equal(changedPublication.audio!.kind, 'delta');
      if (changedPublication.audio!.kind === 'delta') {
        assert.equal(changedPublication.audio!.voices!.length, 1);
        assert(!('payload' in changedPublication.audio!.snapshot!));
      }
      assert.throws(() =>
        applyRuntimePublication(undefined, structuredClone(changedPublication)),
      );
      published = applyRuntimePublication(
        published,
        structuredClone(changedPublication),
      );
      assert.equal(
        published.nativeAudioSnapshot!.payload.source,
        publishedSource,
      );
      assert.deepEqual(published.nativeAudioSnapshot!.payload, played.payload);
      const patch = encoder.encode(played)!;
      assert(patch && !patch.reset);
      assert.equal(patch.voices.length, 1);
      assert(!('payload' in patch));
      for (const malformed of [
        { ...patch, baseSerial: 99 },
        { ...patch, session: 'session:stale' },
        { ...patch, voices: [...patch.voices, ...patch.voices] },
        { ...patch, voices: [{ ...patch.voices[0]!, id: 'voice:unknown' }] },
      ]) {
        assert.throws(() => decoder.apply(structuredClone(malformed), played));
        assert.equal(decoder.payload, before);
      }
      decoder.apply(structuredClone(patch), played);
      assert.deepEqual(decoder.payload, played.payload);
      assert.equal(decoder.payload!.source, before.source);
      assert.equal(decoder.payload!.resources, before.resources);
      assert.deepEqual(host.audioSnapshot()!.payload, played.payload);
      assert.equal(
        host.audioSnapshot()!.payload.resources,
        hostBefore.resources,
      );
      assert.equal(host.renderSnapshot(0, 1)!.payload, renderBefore);
      assert(Object.isFrozen(host.audioSnapshot()!.payload.voices[0]!.state));
      assert.throws(() => decoder.apply(structuredClone(patch), played));
      let listener!: (update: RuntimePublication) => void;
      let refreshes = 0,
        deliveries = 0;
      const unsubscribe = subscribeRuntimePublications(
        (callback) => {
          listener = callback;
          return () => {};
        },
        async () => {
          refreshes++;
        },
        () => {
          deliveries++;
        },
      );
      await turn();
      listener(structuredClone(initialPublication));
      const wrongBase = structuredClone(changedPublication);
      assert(wrongBase.audio?.kind === 'delta');
      wrongBase.audio.baseSequence = -1;
      listener(wrongBase);
      await turn();
      assert.equal(refreshes, 2);
      assert.equal(deliveries, 1);
      listener(new RuntimePublicationEncoder().encode(summary()));
      assert.equal(deliveries, 2);
      unsubscribe();
      const checkpoint = await host.checkpoint();
      await direct.advance(Array.from({ length: 7 }, () => []));
      await host.advanceSummary(Array.from({ length: 7 }, () => []));
      await direct.advance(Array.from({ length: 8 }, () => []));
      await host.advanceSummary(Array.from({ length: 8 }, () => []));
      assert.deepEqual(
        host.audioSnapshot()!.payload,
        direct.audioSnapshot()!.payload,
      );
      const idle = host.audioSnapshot()!,
        work = host.audioWork;
      published = applyRuntimePublication(
        published,
        structuredClone(publication.encode(summary())),
      );
      const idlePublished = published.nativeAudioSnapshot!.payload;
      for (let i = 0; i < 16; i++) {
        await host.advanceSummary(Array.from({ length: 8 }, () => []));
        const update = publication.encode(summary());
        assert.equal(update.audio!.kind, 'reuse');
        assert(!('voices' in update.audio!));
        published = applyRuntimePublication(published, structuredClone(update));
        assert.equal(published.nativeAudioSnapshot!.payload, idlePublished);
      }
      assert.equal(host.audioSnapshot()!.payload, idle.payload);
      assert.deepEqual(host.audioWork, work);
      await host.restore(checkpoint);
      generation++; // Match the real control owner: restore installs a new session generation.
      assert.notEqual(host.audioSnapshot()!.session, idle.session);
      const restoredPublication = publication.encode(summary());
      assert.equal(restoredPublication.audio!.kind, 'replace');
      assert.throws(() => applyRuntimePublication(published, { ...structuredClone(restoredPublication), runtime: { ...restoredPublication.runtime, generation: generation - 1 } }), /RUNTIME_PUBLICATION_IDENTITY/u);
      published = applyRuntimePublication(
        published,
        structuredClone(restoredPublication),
      );
      assert.deepEqual(
        published.nativeAudioSnapshot!.payload,
        host.audioSnapshot()!.payload,
      );
      const stopped = publication.encode({
        status: 'stopped',
        tick: 0,
        seed: 0,
        stateHash: null,
        durationMs: null,
      });
      assert.equal(
        applyRuntimePublication(published, stopped).nativeAudioSnapshot,
        undefined,
      );
      assert.deepEqual(host.audioSnapshot()!.payload, played.payload);
      const empty = {
        ...played,
        session: 'session:empty',
        payload: { source: null, resources: [], voices: [] },
      };
      decoder.apply(structuredClone(encoder.encode(empty)), empty);
      assert.deepEqual(decoder.payload, empty.payload);
      decoder.apply(encoder.encode(undefined), empty);
      assert.equal(decoder.payload, undefined);
      cases.push({
        preset,
        lease,
        changedVoices: 1,
        idleTicks: 128,
        idleComparedVoices: 0,
        idleSentVoices: 0,
        restore: true,
        publicationDeltaAndReuse: true,
        subscriberRefreshRecovery: true,
        rejectedInvalidPatches: 6,
      });
    } finally {
      await host.close();
      await direct.close();
    }
    assert.equal(host.audioSnapshot(), undefined);
  }
}
assert.equal(cases.length, 6);
for (const [path, expected] of Object.entries(hashes))
  assert.equal(hash(path), expected, path);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: 'PASS',
      cases,
      audibleOutput: false,
      performanceQualification: false,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ output, cases }));
