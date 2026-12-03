import type { RuntimeSessionSummary, WorkspaceSnapshot } from '../../workspace/workspace-types.ts';

/** Imperative media ownership, separate from React's immutable runtime snapshots. */
export class WorkbenchLegacyAudio {
  private instances = new Map<string, { element: HTMLAudioElement; busId: string; baseVolume: number }>();
  private buses = new Map([['audio:bus/master', { volume: 1, muted: false }]]);
  private processed = new Set<string>();
  setBuses(buses: WorkspaceSnapshot['audioBuses']) {
    for (const bus of buses ?? []) {
      this.buses.set(bus.id, {
        volume: Math.max(0, Math.min(1, bus.volume)),
        muted: bus.muted,
      });
    }
  }
  update(runtime: Pick<RuntimeSessionSummary, 'audioEvents' | 'status'>, assetPreviews: Record<string, string>, onError: (message: string) => void) {
    const effectiveVolume = (busId: string, baseVolume: number) => {
      const bus = this.buses.get(busId) ?? {
        volume: 1,
        muted: false,
      };
      return bus.muted ? 0 : baseVolume * bus.volume;
    };
    const refreshBus = (busId: string) => {
      for (const instance of this.instances.values()) {
        if (instance.busId === busId) {
          instance.element.volume = effectiveVolume(busId, instance.baseVolume);
        }
      }
    };
    for (const event of runtime.audioEvents ?? []) {
      const payload = event.payload;
      if (this.processed.has(payload.eventId)) continue;
      if (payload.action === 'play') {
        const source = payload.clip
          ? assetPreviews[payload.clip.projectPath]
          : undefined;
        if (!source || !payload.instanceId) continue;
        const element = new Audio(source);
        const busId = payload.busId || 'audio:bus/master';
        const baseVolume = Math.max(0, Math.min(1, payload.volume ?? 1));
        element.loop = payload.loop === true;
        element.volume = effectiveVolume(busId, baseVolume);
        element.addEventListener(
          'ended',
          () => this.instances.delete(payload.instanceId!),
          { once: true },
        );
        this.instances.get(payload.instanceId)?.element.pause();
        this.instances.set(payload.instanceId, {
          element,
          busId,
          baseVolume,
        });
        void element.play().catch((reason: unknown) => {
          onError(`音频播放失败：${String(reason)}`);
        });
      } else if (payload.action === 'stop' && payload.instanceId) {
        const instance = this.instances.get(payload.instanceId);
        instance?.element.pause();
        this.instances.delete(payload.instanceId);
      } else if (payload.action === 'pause' && payload.instanceId) {
        this.instances.get(payload.instanceId)?.element.pause();
      } else if (payload.action === 'resume' && payload.instanceId) {
        const instance = this.instances.get(payload.instanceId);
        if (instance) void instance.element.play();
      } else if (payload.action === 'set-volume') {
        const current = this.buses.get(payload.busId) ?? {
          volume: 1,
          muted: false,
        };
        this.buses.set(payload.busId, {
          ...current,
          volume: Math.max(0, Math.min(1, payload.volume ?? 1)),
        });
        refreshBus(payload.busId);
      } else if (payload.action === 'set-muted') {
        const current = this.buses.get(payload.busId) ?? {
          volume: 1,
          muted: false,
        };
        this.buses.set(payload.busId, {
          ...current,
          muted: payload.muted === true,
        });
        refreshBus(payload.busId);
      }
      this.processed.add(payload.eventId);
    }
    if (runtime.status === 'stopped') {
      for (const instance of this.instances.values()) {
        instance.element.pause();
      }
      this.instances.clear();
      this.processed.clear();
    }
  }
}
