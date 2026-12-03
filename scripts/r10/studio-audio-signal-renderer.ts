import { NativeStudioAudioOutput, webAudioDevice } from '../../studio/electron/renderer/native-audio-output.ts';
import type { NativeAudioSnapshot } from '../../studio/contracts/session-data.ts';

type Capture = {
  id: string;
  firstFrame: number;
  rate: number;
  samples: Float32Array;
};
type Fixture = {
  root: string;
  snapshots: NativeAudioSnapshot[];
  spec: {
    captureSeconds: number;
    settleSeconds: number;
    assertions: { captureTimeoutMs: number };
    lifecycle?: { cycles: number; operationTimeoutMs: number };
    concurrency?: { voices: number; overflowVoices: number };
  };
};
declare global {
  interface Window {
    signalTest: {
      fixture(): Promise<Fixture>;
      resource(
        path: string,
        hash: string,
        root: string,
      ): Promise<{
        bytes: Uint8Array;
        metadata: {
          sampleRate: number;
          channels: number;
          frames: number;
          decodedBytes: number;
        };
      }>;
    };
    signalResult?: unknown;
  }
}
const assert = (ok: unknown, message: string) => {
  if (!ok) throw Error(message);
};
const originalContext = window.AudioContext;
// Preserve the exact method for Reflect.apply and restoration of the test hook.
// oxlint-disable-next-line typescript/unbound-method
const originalConnect = AudioNode.prototype.connect;
let context: AudioContext;
let captureNode: AudioWorkletNode;
let setup: Promise<void>;
class CapturedContext extends originalContext {
  constructor(options?: AudioContextOptions) {
    super(options);
    // The harness observes the context created internally by the production device.
    // oxlint-disable-next-line typescript/no-this-alias
    context = this;
    setup = this.audioWorklet.addModule('signal-worklet.js').then(() => {
      captureNode = new AudioWorkletNode(this, 'r10-signal-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      Reflect.apply(originalConnect, captureNode, [this.destination]);
    });
  }
  override async resume() {
    await setup;
    await super.resume();
  }
}
// The additional branch observes only this isolated renderer's destination mix.
// Use the original method for both branches, so the tap never taps itself.
AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
  const result = Reflect.apply(originalConnect, this, args);
  if (args[0] === context?.destination && this !== captureNode)
    Reflect.apply(originalConnect, this, [captureNode]);
  return result;
} as AudioNode['connect'];
window.AudioContext = CapturedContext;

async function run() {
  const { root, snapshots, spec } = await window.signalTest.fixture();
  const errors: string[] = [];
  const captures: Array<Omit<Capture, 'samples'> & { samples: number[] }> = [];
  const output = new NativeStudioAudioOutput(
    (resource) =>
      window.signalTest.resource(
        resource.projectPath,
        resource.derivedHash ?? resource.sourceHash,
        root,
      ),
    webAudioDevice(),
    (error) => errors.push(error),
  );
  const capture = async (id: string) => {
    const value = await new Promise<Capture>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error(`capture timeout: ${id}`)),
        spec.assertions.captureTimeoutMs,
      );
      captureNode.port.onmessage = ({ data }: MessageEvent<Capture>) => {
        clearTimeout(timer);
        if (data.id === id) resolve(data);
        else reject(Error('capture identity mismatch'));
      };
      captureNode.port.postMessage({
        id,
        skip: Math.ceil(context.sampleRate * spec.settleSeconds),
        frames: Math.ceil(context.sampleRate * spec.captureSeconds),
      });
    });
    assert(!errors.length, errors.join(';'));
    captures.push({ ...value, samples: Array.from(value.samples) });
  };
  const bus = (volume: number, muted = false) => [
    { id: 'bus:master', volume, muted },
  ];
  try {
    output.update(snapshots[0], 'running');
    for (
      let i = 0;
      i < 1000 && !output.work.activeVoices && !errors.length;
      i++
    )
      await new Promise((resolve) => setTimeout(resolve, 10));
    assert(
      output.work.activeVoices === 1,
      `voice did not start: ${errors.join(';')}`,
    );
    await capture('loop');
    output.update(snapshots[0], 'running', bus(0.5));
    await capture('bus-half');
    output.update(snapshots[0], 'running', bus(0.5, true));
    await capture('bus-mute');
    output.update(snapshots[0], 'running', bus(0.5));
    await capture('bus-unmute');
    output.update(snapshots[0], 'paused', bus(0.5));
    await capture('global-pause');
    output.update(snapshots[0], 'running', bus(0.5));
    await capture('global-resume');
    output.update(snapshots[1], 'running', bus(0.5));
    await capture('guest-pause');
    output.update(snapshots[2], 'running', bus(0.5));
    await capture('guest-resume');
    output.update(undefined, 'stopped');
    await capture('stop');
    const signalWork = output.work;
    const lifecycle: Array<{
      cycle: number;
      running: typeof signalWork;
      stopped: typeof signalWork;
    }> = [];
    const waitFor = async (test: () => boolean) => {
      const deadline =
        performance.now() + (spec.lifecycle?.operationTimeoutMs ?? 10000);
      while (!test() && performance.now() < deadline && !errors.length)
        await new Promise((resolve) => setTimeout(resolve, 5));
      assert(test(), `lifecycle timeout or error: ${errors.join(';')}`);
    };
    for (let cycle = 0; cycle < (spec.lifecycle?.cycles ?? 0); cycle++) {
      output.update(snapshots[0], 'running');
      await waitFor(() => output.work.activeVoices === 1);
      const running = output.work;
      output.update(undefined, 'stopped');
      lifecycle.push({ cycle, running, stopped: output.work });
    }
    let concurrency;
    if (spec.concurrency) {
      const count = spec.concurrency.voices;
      const original = snapshots[0]!;
      const originalVoice = original.payload.voices[0]!.state as Record<
        string,
        unknown
      >;
      const expand = (size: number): NativeAudioSnapshot => ({
        ...original,
        session: `session:concurrent-${size}`,
        payload: {
          ...original.payload,
          source: {
            ...original.payload.source!,
            voices: Array.from({ length: size }, (_, i) => ({
              id: `voice:n${i}`,
              key: { object: `actor:n${i}`, component: 'instance:audio' },
            })),
          },
          voices: Array.from({ length: size }, (_, i) => ({
            id: `voice:n${i}`,
            active: true,
            state: {
              ...originalVoice,
              voiceId: `voice:n${i}`,
              volume: Number(originalVoice.volume) / count,
            },
          })),
        },
      });
      const baseline = output.work;
      output.update(expand(count), 'running');
      await waitFor(() => output.work.activeVoices === count);
      await capture('concurrent-before');
      const before = output.work;
      let rejected = '';
      try {
        output.update(expand(spec.concurrency.overflowVoices), 'running');
      } catch (error) {
        rejected = error instanceof Error ? error.message : String(error);
      }
      const after = output.work;
      await capture('concurrent-after');
      output.update(undefined, 'stopped');
      await capture('concurrent-stop');
      concurrency = {
        baseline,
        before,
        after,
        stopped: output.work,
        rejected,
        captures: captures.splice(9),
      };
    }
    output.dispose();
    await waitFor(() => context.state === 'closed');
    return {
      status: 'CAPTURED',
      captures,
      errors,
      work: signalWork,
      lifecycle,
      concurrency,
      finalContextState: context.state,
      sampleRate: context.sampleRate,
      userAgent: navigator.userAgent,
    };
  } finally {
    output.dispose();
  }
}
run()
  .then(
    (result) => {
      window.signalResult = result;
    },
    (error) => {
      window.signalResult = { status: 'FAIL', error: String(error) };
    },
  )
  .finally(() => {
    AudioNode.prototype.connect = originalConnect;
    window.AudioContext = originalContext;
  });
