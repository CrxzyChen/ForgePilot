import type {
  AudioDeviceReply,
  AudioDeviceRequest,
  AudioDeviceRow,
} from '../../contracts/native-audio-device.ts';
import type {
  AudioOutputDeviceV2,
  NativeStudioAudioOutputV2,
} from './native-audio-output-v2.ts';

/** Private backend port; endpoint keys must never be returned to clients. */
export type AudioEndpoint = {
  key: string;
  label: string;
  isDefault: boolean;
  available: boolean;
};
export type PreparedAudioDevice = AudioOutputDeviceV2 & {
  activate(): Promise<void>;
};
export type AudioDeviceBackend = {
  inventory(): Promise<AudioEndpoint[]>;
  create(endpoint: string, lost: () => void): PreparedAudioDevice;
};
type Output = Pick<
  NativeStudioAudioOutputV2,
  'replaceDevice' | 'dispose' | 'unavailable' | 'work'
>;
type Clock = {
  set(callback: () => void, ms: number): unknown;
  clear(timer: unknown): void;
};
const clock: Clock = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};
const token = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  new TextEncoder().encode(v).length <= 256;
function fields(v: unknown, keys: string[]): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => Object.hasOwn(v, k))
  );
}
function admitted(v: unknown): v is AudioDeviceRequest {
  if (
    !fields(v, [
      'protocol',
      'requestId',
      'hostSession',
      'inventoryRevision',
      'operation',
    ]) ||
    v.protocol !== 'native-audio-device/1' ||
    !token(v.requestId) ||
    !token(v.hostSession) ||
    !Number.isSafeInteger(v.inventoryRevision) ||
    (v.inventoryRevision as number) < 0
  )
    return false;
  const op = v.operation;
  return fields(op, ['op'])
    ? op.op === 'inventory' || op.op === 'close'
    : fields(op, ['op', 'device']) &&
        (op.op === 'select' || op.op === 'recover') &&
        token(op.device);
}

/** One operation owner, even after a timeout reply. A timed-out native promise
 * keeps the lane occupied until it settles; no overlapping fallback is allowed. */
export class NativeAudioDeviceController {
  readonly #output: Output;
  readonly #backend: AudioDeviceBackend;
  readonly #host: string;
  readonly #clock: Clock;
  readonly #changed: () => void;
  #rows: AudioDeviceRow[] = [];
  #endpoints = new Map<string, string>();
  #revision = 0;
  #selected: string | null = null;
  #status: AudioDeviceReply['status'] = 'unavailable';
  #closed = false;
  #tail: Promise<void> = Promise.resolve();
  #queued = 0;
  #active = false;
  #activation: object | undefined;

  constructor(
    hostSession: string,
    output: Output,
    backend: AudioDeviceBackend,
    timer: Clock = clock,
    changed: () => void = () => {},
  ) {
    if (!token(hostSession)) throw Error('NATIVE_AUDIO_HOST_SESSION');
    this.#host = hostSession;
    this.#output = output;
    this.#backend = backend;
    this.#clock = timer;
    this.#changed = changed;
  }
  get work() {
    return {
      activeOperations: Number(this.#active),
      queuedOperations: this.#queued,
    };
  }
  snapshot(requestId = 'device:snapshot'): AudioDeviceReply {
    return this.#reply(requestId);
  }
  #reply(
    requestId: string,
    code?: string,
    device: string | null = null,
  ): AudioDeviceReply {
    if (this.#status === 'ready' && !this.#output.work.available)
      this.#status = 'unavailable';
    return {
      protocol: 'native-audio-device/1',
      requestId,
      hostSession: this.#host,
      inventoryRevision: this.#revision,
      generation: this.#output.work.generation,
      status: this.#status,
      selected: this.#selected,
      devices: this.#rows.map((row) => ({ ...row })),
      error: code
        ? { code, device, generation: this.#output.work.generation }
        : null,
    };
  }
  #check(request: AudioDeviceRequest) {
    if (request.hostSession !== this.#host) return 'NATIVE_AUDIO_HOST_SESSION';
    if (request.inventoryRevision !== this.#revision)
      return 'NATIVE_AUDIO_INVENTORY_STALE';
    if (this.#closed && request.operation.op !== 'close')
      return 'NATIVE_AUDIO_DEVICE_CLOSED';
    const op = request.operation;
    if (
      'device' in op &&
      !this.#rows.some((row) => row.id === op.device && row.available)
    )
      return 'NATIVE_AUDIO_DEVICE_UNKNOWN';
    return undefined;
  }
  request(candidate: unknown): Promise<AudioDeviceReply> {
    if (!admitted(candidate))
      return Promise.resolve(
        this.#reply('invalid', 'NATIVE_AUDIO_DEVICE_REQUEST'),
      );
    // Detach queued requests from caller mutation.
    const request = structuredClone(candidate);
    const invalid = this.#check(request);
    if (invalid)
      return Promise.resolve(this.#reply(request.requestId, invalid));
    if (this.#queued >= 4)
      return Promise.resolve(
        this.#reply(request.requestId, 'NATIVE_AUDIO_DEVICE_QUEUE_FULL'),
      );
    this.#queued++;
    this.#changed();
    return new Promise((resolve) => {
      let expired = false;
      let started = false;
      const target =
        'device' in request.operation ? request.operation.device : null;
      // Bound caller waiting time too. A queued timeout cancels that request;
      // it must not interrupt a different operation that already owns the lane.
      const timer = this.#clock.set(() => {
        expired = true;
        if (started) {
          this.#activation = undefined;
          this.#output.unavailable();
          this.#status = 'failed';
        }
        resolve(
          this.#reply(request.requestId, 'NATIVE_AUDIO_DEVICE_TIMEOUT', target),
        );
        this.#changed();
      }, 5000);
      const task = this.#tail.then(async () => {
        this.#queued--;
        if (expired) {
          this.#clock.clear(timer);
          this.#changed();
          return;
        }
        const stale = this.#check(request);
        if (stale) {
          this.#clock.clear(timer);
          resolve(this.#reply(request.requestId, stale));
          this.#changed();
          return;
        }
        this.#active = true;
        started = true;
        this.#changed();
        try {
          await this.#run(request, () => expired);
          if (!expired) resolve(this.#reply(request.requestId));
        } catch {
          if (!expired) {
            this.#activation = undefined;
            this.#output.unavailable();
            this.#status = 'failed';
            resolve(
              this.#reply(
                request.requestId,
                'NATIVE_AUDIO_DEVICE_OPERATION_FAILED',
                target,
              ),
            );
          }
        } finally {
          this.#clock.clear(timer);
          this.#active = false;
          this.#changed();
        }
      });
      this.#tail = task.catch(() => {});
    });
  }
  async #run(request: AudioDeviceRequest, expired: () => boolean) {
    const op = request.operation;
    if (op.op === 'inventory') {
      const endpoints = await this.#backend.inventory();
      if (expired()) return;
      if (
        endpoints.length > 64 ||
        new Set(endpoints.map((e) => e.key)).size !== endpoints.length ||
        endpoints.filter((e) => e.isDefault).length > 1 ||
        endpoints.some(
          (e) =>
            !token(e.key) ||
            typeof e.label !== 'string' ||
            new TextEncoder().encode(e.label).length > 256 ||
            typeof e.available !== 'boolean' ||
            typeof e.isDefault !== 'boolean',
        )
      )
        throw Error('NATIVE_AUDIO_INVENTORY_INVALID');
      const previous = new Map(
        [...this.#endpoints].map(([id, key]) => [key, id]),
      );
      const ids = new Map<string, string>();
      const rows = endpoints
        .map((endpoint) => {
          const id =
            previous.get(endpoint.key) ?? `audio-device:${crypto.randomUUID()}`;
          ids.set(id, endpoint.key);
          return {
            id,
            label: endpoint.label,
            isDefault: endpoint.isDefault,
            available: endpoint.available,
          };
        })
        .sort((a, b) => a.id.localeCompare(b.id));
      if (JSON.stringify(rows) !== JSON.stringify(this.#rows)) {
        if (this.#revision === Number.MAX_SAFE_INTEGER)
          throw Error('NATIVE_AUDIO_INVENTORY_OVERFLOW');
        this.#revision++;
        this.#rows = rows;
        this.#endpoints = ids;
      }
      if (
        this.#selected &&
        !rows.some((r) => r.id === this.#selected && r.available)
      )
        this.#lost();
      return;
    }
    this.#activation = undefined;
    if (op.op === 'close') {
      this.#closed = true;
      await this.#output.dispose();
      if (!expired()) {
        this.#status = 'closed';
        this.#selected = null;
      }
      return;
    }
    const key = this.#endpoints.get(op.device)!;
    const activation = {};
    await this.#output.replaceDevice(
      async () => {
        if (expired()) throw Error('NATIVE_AUDIO_DEVICE_TIMEOUT');
        this.#activation = activation;
        return this.#backend.create(key, () => {
          if (this.#activation === activation) this.#lost();
        });
      },
      async (device) => {
        await (device as PreparedAudioDevice).activate();
      },
    );
    if (expired()) return;
    if (!this.#output.work.available || this.#activation !== activation)
      throw Error('NATIVE_AUDIO_DEVICE_LOST');
    this.#selected = op.device;
    this.#status = 'ready';
  }
  #lost() {
    this.#activation = undefined;
    this.#output.unavailable();
    this.#status = 'unavailable';
    this.#changed();
  }
}
