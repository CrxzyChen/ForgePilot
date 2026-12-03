import type { AudioCursor } from './native-audio-output.ts';
import { nativeAudioPcmBacking } from './native-audio-pcm-cache.ts';
import type {
  AudioDeviceBackend,
  AudioEndpoint,
} from './native-audio-device-controller.ts';

type SinkContext = AudioContext & {
  setSinkId(id: string): Promise<void>;
  readonly sinkId: string | object;
};
type Devices = Pick<
  MediaDevices,
  'enumerateDevices' | 'addEventListener' | 'removeEventListener'
>;

/** Aliases are resolved only through native group identity, never label matching.
 * An alias without a unique concrete endpoint cannot establish a default. */
export function concreteAudioEndpoints(
  devices: readonly MediaDeviceInfo[],
): AudioEndpoint[] {
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  const concrete = outputs.filter(
    (d) =>
      d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications',
  );
  if (
    new Set(concrete.map((d) => d.deviceId)).size !== concrete.length ||
    concrete.length > 64
  )
    throw Error('NATIVE_AUDIO_INVENTORY_INVALID');
  const alias = outputs.find((d) => d.deviceId === 'default');
  const defaults = alias?.groupId
    ? concrete.filter((d) => d.groupId === alias.groupId)
    : [];
  return concrete.map((d) => ({
    key: d.deviceId,
    label: d.label,
    available: true,
    isDefault: defaults.length === 1 && defaults[0]!.deviceId === d.deviceId,
  }));
}

/** Concrete adapter, independent of public project admission. It never requests
 * microphone access or installs a fallback endpoint to manufacture availability. */
export function webAudioBackendV2(
  devices: Devices = navigator.mediaDevices,
  contextFactory: () => SinkContext = () => new AudioContext() as SinkContext,
): AudioDeviceBackend {
  return {
    async inventory() {
      if (!devices?.enumerateDevices)
        throw Error('NATIVE_AUDIO_INVENTORY_UNAVAILABLE');
      return concreteAudioEndpoints(await devices.enumerateDevices());
    },
    create(endpoint, lost) {
      const context = contextFactory();
      let armed = false,
        closing = false,
        closed = false,
        checkAgain = false,
        inventoryLost = false;
      let checkTask: Promise<void> | undefined;
      let cohortOwner: object | undefined;
      let cohortWhen = 0;
      const cursors = new Set<AudioCursor>();
      const loss = () => {
        if (armed && !closing) {
          armed = false;
          lost();
        }
      };
      const state = () => {
        if (context.state !== 'running') loss();
      };
      const sink = () => {
        if (context.sinkId !== endpoint) loss();
      };
      const changed = (): Promise<void> => {
        if (closing || closed) return Promise.resolve();
        if (checkTask) {
          checkAgain = true;
          return checkTask;
        }
        checkAgain = false;
        checkTask = Promise.resolve()
          .then(async () => {
            try {
              for (;;) {
                const current = concreteAudioEndpoints(
                  await devices.enumerateDevices(),
                );
                if (!current.some((d) => d.key === endpoint)) {
                  inventoryLost = true;
                  loss();
                }
                if (!checkAgain || inventoryLost || closing) break;
                checkAgain = false;
              }
            } catch {
              inventoryLost = true;
              loss();
            }
          })
          .finally(() => {
            checkTask = undefined;
          });
        return checkTask;
      };
      const onChange = () => {
        void changed();
      };
      context.addEventListener('statechange', state);
      context.addEventListener('sinkchange', sink);
      devices.addEventListener('devicechange', onChange);
      return {
        async activate() {
          if (closing || typeof context.setSinkId !== 'function')
            throw Error('NATIVE_AUDIO_SINK_UNAVAILABLE');
          // Revalidate the concrete endpoint after queuing/retiring the old one.
          const current = concreteAudioEndpoints(
            await devices.enumerateDevices(),
          );
          if (!current.some((d) => d.key === endpoint))
            throw Error('NATIVE_AUDIO_DEVICE_REMOVED');
          await context.setSinkId(endpoint);
          await context.resume();
          // A change may finish while setSinkId/resume is pending, before loss
          // callbacks are armed. Retain that failure and await any current
          // check before acknowledging activation; recovery needs a new owner.
          await checkTask;
          if (
            closing ||
            inventoryLost ||
            context.state !== 'running' ||
            context.sinkId !== endpoint
          )
            throw Error('NATIVE_AUDIO_DEVICE_ACTIVATION_FAILED');
          armed = true;
        },
        start(_id, pcm, seconds, loop, volume, cohort) {
          if (
            !armed ||
            closing ||
            context.state !== 'running' ||
            context.sinkId !== endpoint
          )
            throw Error('NATIVE_AUDIO_DEVICE_UNAVAILABLE');
          let when = 0;
          if (cohort) {
            if (cohort !== cohortOwner) {
              cohortOwner = cohort;
              cohortWhen = context.currentTime + 0.02;
            }
            when = cohortWhen;
          }
          const source = context.createBufferSource(),
            gain = context.createGain();
          let stopped = false;
          const disconnect = () => {
            stopped = true;
            source.onended = null;
            source.disconnect();
            gain.disconnect();
            cursors.delete(cursor);
          };
          const cursor: AudioCursor = {
            stop() {
              if (!stopped) {
                try {
                  source.stop();
                } finally {
                  disconnect();
                }
              }
            },
            gain(value) {
              if (!stopped && gain.gain.value !== value)
                gain.gain.setValueAtTime(value, context.currentTime);
            },
          };
          try {
            source.buffer = nativeAudioPcmBacking(pcm) as AudioBuffer;
            source.loop = loop;
            gain.gain.value = volume;
            source.connect(gain);
            gain.connect(context.destination);
            source.onended = disconnect;
            if (cohort && context.currentTime >= when)
              throw Error('NATIVE_AUDIO_SOURCE_COHORT_LATE');
            source.start(when, seconds);
            cursors.add(cursor);
            return cursor;
          } catch (error) {
            disconnect();
            throw error;
          }
        },
        async close() {
          if (closed) return;
          closing = true;
          armed = false;
          for (const cursor of cursors) cursor.stop();
          // Keep the context owner after failure; a later close retries it.
          if (context.state !== 'closed') await context.close();
          context.removeEventListener('statechange', state);
          context.removeEventListener('sinkchange', sink);
          devices.removeEventListener('devicechange', onChange);
          // Context closure does not cancel a pending inventory request. Keep
          // ownership until it settles; the controller bounds the caller wait.
          await checkTask;
          closed = true;
        },
      };
    },
  };
}

export function decodeWebAudioV2(bytes: ArrayBuffer, sampleRate: number) {
  return new OfflineAudioContext(1, 1, sampleRate).decodeAudioData(bytes);
}
