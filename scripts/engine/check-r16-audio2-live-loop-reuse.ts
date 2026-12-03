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
const deps = await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function counted(run:()=>void){const original=globalThis.BigInt;let calls=0;globalThis.BigInt=new Proxy(original,{apply(target,thisArg,args){calls++;return Reflect.apply(target,thisArg,args);}});try{run();return calls;}finally{globalThis.BigInt=original;}}
await runEngineGate('R16','r16-game-ui-audio/1',process.argv.includes('--baseline')?'audio2-live-loop-reuse-baseline':'audio2-live-loop-reuse',process.argv.includes('--baseline')?'BASELINE':'LIVE_CURSOR_REUSE_NOT_ENDPOINT_OR_RSS',[
 {id:'600hot-updates32immutable-live-loops-no-phase-reallocation',async run(){const o=await owner();try{const p=freezeAudioV2(payload());o.publish(p,2);const before=o.output.work;const calls=counted(()=>{for(let tick=3;tick<=602;tick++)o.publish(p,tick);});const after=o.output.work;assert.equal(after.starts,32);assert.equal(o.stops(),0);assert.equal(after.decodes,4);assert.equal(after.plans,before.plans);assert.deepEqual(o.diagnostics,[]);assert.equal(calls,0,'Unchanged live loops must not recompute phase with BigInt: '+calls);return{updates:600,voices:32,bigIntCalls:calls,before,after};}finally{await o.output.dispose();}}},
 {id:'unchanged-nonloop-ends-at-exact-committed-boundary',async run(){const o=await owner();try{const p=payload();for(const v of p.voices)v.state!.loop=false;const frozen=freezeAudioV2(p);o.publish(frozen,2);assert.equal(o.live.size,32);const calls=counted(()=>{for(let tick=3;tick<=59;tick++)o.publish(frozen,tick);});assert(calls>0);assert.equal(o.live.size,32);o.publish(frozen,60);assert.equal(o.live.size,0);assert.equal(o.output.work.starts,64);assert.equal(o.stops(),64);assert.deepEqual(o.diagnostics,[]);return{endTick:60,bigIntCalls:calls,work:o.output.work};}finally{await o.output.dispose();}}},
 {id:'pause-resume-seek-and-mutable-phase-change-do-not-reuse-stale-cursors',async run(){const o=await owner();try{const p=freezeAudioV2(payload());o.publish(p,2);o.publish(p,30,'paused');assert.equal(o.live.size,0);o.publish(p,30);assert.equal(o.output.work.starts,64);const seek=payload();for(const v of seek.voices){v.state!.anchorTick=30;v.state!.positionUnits=12000*60;}o.publish(seek,30);assert.equal(o.output.work.starts,96);seek.voices[0]!.state!.positionUnits+=60;o.publish(seek,31);assert.equal(o.output.work.starts,97);assert.equal(o.live.size,32);assert.deepEqual(o.diagnostics,[]);return{work:o.output.work,stops:o.stops()};}finally{await o.output.dispose();}}},
 {id:'gain-only-change-updates-live-cursor-without-restart',async run(){const o=await owner();try{const p=payload();p.buses.find(b=>b.id==='bus:master')!.state!.volume=0.5;o.publish(freezeAudioV2(p),2);assert.equal(o.output.work.starts,32);assert.equal(o.stops(),0);assert.equal(o.output.work.gainWrites,32);assert.deepEqual(o.diagnostics,[]);return{work:o.output.work};}finally{await o.output.dispose();}}}
],[fixturePath,'docs/testing/R16-AUDIO2-LIVE-LOOP-REUSE.json',...Object.keys(deps.metafile!.inputs)]);
