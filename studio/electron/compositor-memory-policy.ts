import type { App } from 'electron';

/** Visible compositor resource capacity; not a GPU/process memory ceiling. */
export const STUDIO_COMPOSITOR_MEMORY_POLICY = Object.freeze({
  version: 'studio-compositor-memory-policy/1',
  visibleResourceMiB: 128,
});

export function applyStudioCompositorMemoryPolicy(app: Pick<App, 'isReady' | 'commandLine'>): void {
  if (app.isReady()) throw Error('STUDIO_COMPOSITOR_MEMORY_POLICY_AFTER_READY');
  app.commandLine.appendSwitch('force-gpu-mem-available-mb',
    String(STUDIO_COMPOSITOR_MEMORY_POLICY.visibleResourceMiB));
}
