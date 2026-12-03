import type { NativeAudioDeliverySnapshot } from '../../contracts/native-audio-delivery.ts';
import { isAudioSnapshotV2 } from '../../contracts/native-audio-delivery.ts';
import { NativeAudioDeliveryLedger, AUDIO_DELIVERY_CAPACITY, admitWaitingAudio, type AudioDeliveryReceipt } from './native-audio-delivery-ledger.ts';
import type {
  AudioDeviceReply,
  AudioDeviceRequest,
} from '../../contracts/native-audio-device.ts';
import type {
  AudioOutputDiagnosticV2,
  NativeStudioAudioOutputV2,
} from './native-audio-output-v2.ts';
import type { NativeStudioAudioOutput } from './native-audio-output.ts';
import {
  NativeAudioDeviceController,
  type AudioDeviceBackend,
} from './native-audio-device-controller.ts';

type Publication = {
  snapshot: NativeAudioDeliverySnapshot | undefined;
  status: string;
  buses: readonly { id: string; volume: number; muted: boolean }[];
};
type Lease = {
  deliveryScope: object;
  root: string;
  latest?: Publication;
  failed: boolean;
  failedSession?: string;
  report(message: string): void;
};
type Family = 'audio1' | 'audio2';
type Owner = {
  lease: Lease;
  deliveryScope: object;
  family: Family;
  retiring: boolean;
  automatic: boolean;
  apply(publication: Publication): void;
  silence(): void;
  close(): Promise<void>;
  retryDelivery?(): void;
  controller?: NativeAudioDeviceController;
};
export type StudioAudioState = {
  phase: 'inactive' | 'starting' | 'active' | 'retiring' | 'blocked';
  family: Family | null;
  device: AudioDeviceReply | null;
  error: { code: string; voice: string | null; generation: number } | null;
  activeOperations: number;
  queuedOperations: number;
  delivery: NativeAudioDeliveryLedger['summary'];
  deliveryReceipts: readonly AudioDeliveryReceipt[];
  deliveryHistoryTruncated: number;
};
export type StudioAudioFactories = {
  selectProject?(root: string): void;
  legacy(
    root: string,
    report: (message: string) => void,
  ): NativeStudioAudioOutput;
  output(
    root: string,
    report: (diagnostic: AudioOutputDiagnosticV2) => void,
  ): NativeStudioAudioOutputV2;
  backend(): AudioDeviceBackend;
};
const desiredFamily = (lease: Lease | undefined): Family | undefined => {
  const p = lease?.latest;
  return !lease?.failed && p?.snapshot && p.status !== 'stopped'
    ? isAudioSnapshotV2(p.snapshot)
      ? 'audio2'
      : 'audio1'
    : undefined;
};

/** Renderer-lifetime owner. React leases publish intent, but never own or drop
 * a pending native close. Successors remain blocked until retirement is acknowledged. */
export class NativeStudioAudioSession {
  readonly #factories: StudioAudioFactories;
  readonly #listeners = new Set<() => void>();
  #deliveryPublishQueued = false;
  readonly #delivery = new NativeAudioDeliveryLedger(() => {
    if (this.#deliveryPublishQueued) return;
    this.#deliveryPublishQueued = true;
    queueMicrotask(() => { this.#deliveryPublishQueued = false; this.#publish(); });
  });
  #deliveryReceipts: readonly AudioDeliveryReceipt[] = Object.freeze([]);
  #deliveryHistoryTruncated = 0;
  #desired: Lease | undefined;
  #owner: Owner | undefined;
  #busy = false;
  #blocked = false;
  #error: StudioAudioState['error'] = null;
  #state: StudioAudioState = {
    phase: 'inactive',
    family: null,
    device: null,
    error: null,
    activeOperations: 0,
    queuedOperations: 0,
    delivery: this.#delivery.summary,
    deliveryReceipts: this.#deliveryReceipts,
    deliveryHistoryTruncated: 0,
  };
  constructor(factories: StudioAudioFactories) {
    this.#factories = factories;
  }
  getSnapshot = () => this.#state;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  #publish = () => {
    const receipts = this.#delivery.takeReceipts();
    if (receipts.length) {
      const combined = [...this.#deliveryReceipts, ...receipts];
      this.#deliveryHistoryTruncated += Math.max(0, combined.length - AUDIO_DELIVERY_CAPACITY);
      this.#deliveryReceipts = Object.freeze(combined.slice(-AUDIO_DELIVERY_CAPACITY));
    }
    const owner = this.#owner;
    const next: StudioAudioState = {
      phase: this.#blocked
        ? 'blocked'
        : owner?.retiring
          ? 'retiring'
          : this.#busy
            ? 'starting'
            : owner
              ? 'active'
              : 'inactive',
      family: owner?.family ?? null,
      device: owner?.controller?.snapshot() ?? null,
      error: this.#error,
      activeOperations: owner?.controller?.work.activeOperations ?? 0,
      queuedOperations: owner?.controller?.work.queuedOperations ?? 0,
      delivery: this.#delivery.summary,
      deliveryReceipts: this.#deliveryReceipts,
      deliveryHistoryTruncated: this.#deliveryHistoryTruncated,
    };
    if (JSON.stringify(next) === JSON.stringify(this.#state)) return;
    this.#state = next;
    for (const listener of this.#listeners) listener();
  };
  #report(code: string, voice: string | null = null, generation = 0) {
    this.#error = { code, voice, generation };
    this.#desired?.report(`原生音频：${code}`);
    this.#publish();
  }
  acquire(root: string, report: (message: string) => void) {
    this.#factories.selectProject?.(root);
    if (this.#desired) this.#delivery.cancel(this.#desired.deliveryScope, 'NATIVE_AUDIO_DELIVERY_LEASE_REPLACED', true);
    const lease: Lease = { root, failed: false, report, deliveryScope: {} };
    this.#desired = lease;
    this.#silenceObsolete();
    this.#kick();
    return {
      update: (
        snapshot: NativeAudioDeliverySnapshot | undefined,
        status: string,
        buses: Publication['buses'],
      ) => {
        if (this.#desired !== lease) return;
        if (
          lease.failed &&
          snapshot &&
          snapshot.session !== lease.failedSession
        ) {
          lease.failed = false;
          lease.failedSession = undefined;
        }
        if (lease.failed) return;
        try {
          const family = snapshot && status !== 'stopped' ? (isAudioSnapshotV2(snapshot) ? 'audio2' : 'audio1') : undefined;
          let publication = { snapshot, status, buses };
          if (this.#owner?.lease === lease && !this.#owner.retiring && this.#owner.family === family) {
            this.#owner.apply(publication);
          } else if (snapshot && family === 'audio2' && isAudioSnapshotV2(snapshot)) {
            if (this.#owner?.retiring && this.#owner.deliveryScope === lease.deliveryScope) lease.deliveryScope = {};
            const previous = lease.latest?.snapshot;
            const admitted = admitWaitingAudio(snapshot, previous && isAudioSnapshotV2(previous) ? previous : undefined);
            this.#delivery.admit(lease.deliveryScope, admitted, !!previous && lease.latest?.status !== 'running' && status === 'running');
            publication = { ...publication, snapshot: admitted };
          } else this.#delivery.cancel(lease.deliveryScope, 'NATIVE_AUDIO_DELIVERY_CLOSED', true);
          lease.latest = publication;
          this.#silenceObsolete();
        } catch (error) {
          this.#failPublication(lease, error, snapshot?.session);
        }
        this.#kick();
      },
      release: () => {
        if (this.#desired !== lease) return;
        this.#delivery.cancel(lease.deliveryScope, 'NATIVE_AUDIO_DELIVERY_CLOSED', true);
        this.#desired = undefined;
        this.#silenceObsolete();
        this.#kick();
      },
    };
  }
  #matches() {
    return (
      !!this.#owner &&
      !this.#owner.retiring &&
      this.#owner.lease === this.#desired &&
      this.#owner.family === desiredFamily(this.#desired)
    );
  }
  #silenceObsolete() {
    if (this.#owner && !this.#matches() && !this.#owner.retiring) {
      this.#owner.retiring = true;
      this.#owner.automatic = false;
      this.#owner.silence();
      this.#publish();
    }
  }
  #failPublication(lease: Lease, error: unknown, session = lease.latest?.snapshot?.session) {
    lease.failed = true;
    lease.failedSession = session;
    this.#delivery.cancel(lease.deliveryScope, 'NATIVE_AUDIO_DELIVERY_SESSION_FAILED', true);
    this.#silenceObsolete();
    this.#report(error instanceof Error ? error.message : String(error));
  }
  #make(lease: Lease, family: Family): Owner {
    if (family === 'audio1') {
      const output = this.#factories.legacy(lease.root, (code) => {
        if (this.#owner?.lease === lease && !this.#owner.retiring)
          this.#report(code);
      });
      // Share the underlying close while it is pending, including after timeout.
      let closing: Promise<void> | undefined;
      return {
        lease,
        deliveryScope: lease.deliveryScope,
        family,
        retiring: false,
        automatic: false,
        apply: (p) => output.update(p.snapshot, p.status, p.buses),
        silence: () => output.update(undefined, 'stopped', []),
        close: async () => {
          closing ??= Promise.resolve()
            .then(() => output.dispose())
            .finally(() => {
              closing = undefined;
            });
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              closing,
              new Promise<never>((_, reject) => {
                timer = setTimeout(
                  () => reject(Error('NATIVE_AUDIO_DEVICE_TIMEOUT')),
                  5000,
                );
              }),
            ]);
          } finally {
            clearTimeout(timer);
          }
        },
      };
    }
    const output = this.#factories.output(lease.root, (d) => {
      if (this.#owner?.lease === lease && !this.#owner.retiring)
        this.#report(d.code, d.voice, d.generation);
    });
    output.bindDelivery(this.#delivery, lease.deliveryScope);
    const controller = new NativeAudioDeviceController(
      `studio-audio:${crypto.randomUUID()}`,
      output,
      this.#factories.backend(),
      undefined,
      this.#publish,
    );
    return {
      lease,
      deliveryScope: lease.deliveryScope,
      family,
      controller,
      retiring: false,
      automatic: true,
      retryDelivery: () => output.retryDelivery(),
      apply: (p) =>
        output.update(
          p.snapshot && isAudioSnapshotV2(p.snapshot) ? p.snapshot : undefined,
          p.status,
        ),
      silence: () => {
        output.update(undefined, 'stopped');
        output.unavailable();
      },
      close: async () => {
        const reply = await controller.request(
          this.#wire(controller, { op: 'close' }),
        );
        if (reply.error || reply.status !== 'closed')
          throw Error(reply.error?.code ?? 'NATIVE_AUDIO_DEVICE_RETIREMENT');
      },
    };
  }
  #wire(
    controller: NativeAudioDeviceController,
    operation: AudioDeviceRequest['operation'],
  ): AudioDeviceRequest {
    const current = controller.snapshot();
    return {
      protocol: current.protocol,
      requestId: `audio-request:${crypto.randomUUID()}`,
      hostSession: current.hostSession,
      inventoryRevision: current.inventoryRevision,
      operation,
    };
  }
  #kick() {
    if (this.#busy || this.#blocked || this.#matches()) return;
    if (!this.#owner && !desiredFamily(this.#desired)) return;
    this.#busy = true;
    this.#publish();
    void this.#drain().finally(() => {
      this.#busy = false;
      this.#publish();
      this.#kick();
    });
  }
  async #drain() {
    // There is only one latest desired lease/publication, never a Tick queue.
    while (!this.#matches()) {
      if (this.#owner) {
        const retiring = this.#owner;
        retiring.retiring = true;
        retiring.automatic = false;
        retiring.silence();
        this.#publish();
        try {
          await retiring.close();
        } catch (error) {
          this.#blocked = true;
          this.#report(error instanceof Error ? error.message : String(error));
          return;
        }
        this.#owner = undefined;
      }
      const lease = this.#desired,
        family = desiredFamily(lease);
      if (!lease || !family) return;
      this.#error = null;
      try {
        const owner = this.#make(lease, family);
        this.#owner = owner;
        owner.apply(lease.latest!); // Admission precedes inventory or activation.
        this.#publish();
        if (owner.controller) {
          const control = owner.controller;
          const inventory = await control.request(
            this.#wire(control, { op: 'inventory' }),
          );
          if (!this.#matches() || !owner.automatic) continue;
          if (inventory.error)
            this.#report(inventory.error.code, null, inventory.generation);
          else {
            const endpoint = inventory.devices.find(
              (d) => d.available && d.isDefault,
            );
            if (!endpoint) this.#report('NATIVE_AUDIO_DEFAULT_UNAVAILABLE');
            else {
              const reply = await control.request(
                this.#wire(control, { op: 'select', device: endpoint.id }),
              );
              if (this.#matches() && reply.error)
                this.#report(reply.error.code, null, reply.generation);
            }
          }
          owner.automatic = false;
        }
      } catch (error) {
        this.#failPublication(lease, error);
      }
    }
  }
  async request(candidate: unknown): Promise<AudioDeviceReply> {
    const owner = this.#owner;
    if (!owner?.controller) throw Error('NATIVE_AUDIO_HOST_UNAVAILABLE');
    if (owner.retiring) throw Error('NATIVE_AUDIO_DEVICE_RETIRING');
    owner.automatic = false;
    const operation = (candidate as Partial<AudioDeviceRequest> | null)?.operation?.op;
    const reply = await owner.controller.request(candidate);
    if (this.#owner === owner) {
      if (reply.error) this.#report(reply.error.code, null, reply.generation);
      else this.#error = null;
      if (!reply.error && !owner.retiring && this.#matches() && (operation === 'select' || operation === 'recover')) {
        try { owner.retryDelivery?.(); }
        catch (error) { this.#report(error instanceof Error ? error.message : String(error)); }
      }
      this.#publish();
    }
    return reply;
  }
  retryRetirement() {
    if (!this.#blocked) return;
    this.#blocked = false;
    this.#error = null;
    this.#kick();
  }
}
