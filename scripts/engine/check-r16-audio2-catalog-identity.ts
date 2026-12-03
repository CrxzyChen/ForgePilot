import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";
import { NativeStudioAudioOutputV2 } from "../../studio/electron/renderer/native-audio-output-v2.ts";
import { decodeNativeAudioWave } from "../../studio/compiler/native-audio-wave.ts";
import { freezeAudioV2 } from "../../studio/resource-validation/native-audio-delivery-v2.ts";
import type { NativeAudioPayloadV2 } from "../../studio/contracts/native-audio-v2.ts";
import { runEngineGate } from "./evidence.ts";

const fixturePath = "fixtures/engine/runtime/audio2-player-reference.json";
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as {
  waves: Record<string, string>;
  steps: Array<{ expected: NativeAudioPayloadV2 }>;
};
const payload = () => structuredClone(fixture.steps[0]!.expected);
async function owner() {
  const live = new Set<string>();
  const diagnostics: unknown[] = [];
  let stops = 0;
  const output = new NativeStudioAudioOutputV2(
    async (resource) => {
      const bytes = Uint8Array.from(
        Buffer.from(fixture.waves[resource.projectPath]!, "base64"),
      );
      const clip = fixture.steps[0]!.expected.source!.clips.find(
        (c) => c.sha256 === resource.sourceHash,
      )!;
      return {
        bytes,
        metadata: {
          sampleRate: clip.sample_rate,
          channels: clip.channels,
          frames: clip.frames,
          decodedBytes: clip.decodedBytes,
        },
      };
    },
    async (bytes) => {
      const decoded = decodeNativeAudioWave(Buffer.from(bytes));
      const channels = Array.from({ length: decoded.channels }, (_, channel) =>
        Float32Array.from(
          { length: decoded.frames },
          (_, frame) => decoded.samples[frame * decoded.channels + channel]!,
        ),
      );
      return {
        sampleRate: decoded.sampleRate,
        length: decoded.frames,
        numberOfChannels: decoded.channels,
        getChannelData: (channel) => channels[channel]!,
      };
    },
    (d) => diagnostics.push(d),
  );
  await output.replaceDevice(async () => ({
    start(id) {
      assert(!live.has(id));
      live.add(id);
      return {
        stop() {
          assert(live.delete(id));
          stops++;
        },
        gain() {},
      };
    },
    async close() {
      assert.equal(live.size, 0);
    },
  }));
  const publish = (p: NativeAudioPayloadV2, tick = 1, status = "running") =>
    output.update(
      {
        session: "session:catalog-copy",
        revision: "revision:catalog-copy",
        tick,
        payload: p,
      },
      status,
    );
  publish(freezeAudioV2(payload()));
  for (let i = 0; i < 200 && live.size !== 32; i++) await delay(5);
  assert.equal(live.size, 32);
  assert.equal(output.work.decodes, 4);
  return { output, publish, live, diagnostics, stops: () => stops };
}
const deps = await build({
  entryPoints: [process.argv[1]!],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  metafile: true,
  logLevel: "silent",
});
await runEngineGate(
  "R16",
  "r16-game-ui-audio/1",
  process.argv.includes("--baseline")
    ? "audio2-catalog-identity-baseline"
    : "audio2-catalog-identity",
  process.argv.includes("--baseline")
    ? "BASELINE"
    : "OUTPUT_CATALOG_VALUE_IDENTITY_NOT_DEVICE_QUALIFICATION",
  [
    {
      id: "command-copy-and-immutable-publication-do-not-restart-live-voices",
      async run() {
        const o = await owner();
        try {
          const before = o.output.work;
          for (let tick = 2; tick <= 12; tick++)
            o.publish(tick % 2 ? freezeAudioV2(payload()) : payload(), tick);
          assert.equal(o.output.work.starts, 32);
          assert.equal(o.stops(), 0);
          assert.equal(o.output.work.decodes, 4);
          o.publish(payload(), 12, "paused");
          assert.equal(o.stops(), 32);
          o.publish(payload(), 12);
          o.publish(freezeAudioV2(payload()), 13);
          o.publish(payload(), 13);
          assert.equal(o.output.work.starts, 64);
          assert.equal(o.stops(), 32);
          assert.deepEqual(o.diagnostics, []);
          return { before, after: o.output.work, stops: o.stops() };
        } finally {
          await o.output.dispose();
        }
      },
    },
    {
      id: "mutable-catalog-change-is-revalidated-and-invalid-change-is-atomic",
      async run() {
        const o = await owner();
        try {
          const changed = payload();
          changed.source!.voices[0]!.emitter = structuredClone(
            changed.source!.listener,
          );
          // An emitter binding cannot alias the listener component.
          const before = o.output.work;
          assert.throws(() => o.publish(changed, 2));
          assert.deepEqual(o.output.work, before);
          assert.equal(o.stops(), 0);
          const valid = payload();
          valid.source!.voices[0]!.emitter = structuredClone(
            valid.emitters[0]!.key,
          );
          o.publish(valid, 2);
          assert.equal(o.output.work.starts, 64);
          assert.equal(o.stops(), 32);
          assert.equal(o.output.work.decodes, 4);
          // Mutating a previously submitted caller-owned object must not hit identity reuse.
          valid.source!.clips[0]!.frames++;
          assert.throws(() => o.publish(valid, 3));
          assert.equal(o.output.work.starts, 64);
          assert.equal(o.stops(), 32);
          return { work: o.output.work, stops: o.stops() };
        } finally {
          await o.output.dispose();
        }
      },
    },
  ],
  [fixturePath, ...Object.keys(deps.metafile!.inputs)],
);
