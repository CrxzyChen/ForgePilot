import type { App } from 'electron';

/** VM nursery policy only. Blink, GPU, native buffers and total process/tree
 * memory still require their independent budgets and measurements. */
export const STUDIO_RENDERER_MEMORY_POLICY = Object.freeze({
  version: 'studio-renderer-memory-policy/1',
  maxSemiSpaceMiB: 4,
});

export function applyStudioRendererMemoryPolicy(app: Pick<App, 'isReady' | 'commandLine'>): void {
  if (app.isReady()) throw Error('STUDIO_RENDERER_MEMORY_POLICY_AFTER_READY');
  const existing = app.commandLine.getSwitchValue('js-flags');
  app.commandLine.appendSwitch('js-flags',
    [existing, `--max-semi-space-size=${STUDIO_RENDERER_MEMORY_POLICY.maxSemiSpaceMiB}`].filter(Boolean).join(' '));
}
