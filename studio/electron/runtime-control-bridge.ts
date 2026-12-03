import type { StudioCommandRegistry } from '../workspace/studio-command-registry.ts';
import type { RuntimeSessionSummary } from '../workspace/workspace-types.ts';

export type StudioRuntimeControl = 'runtime.pause' | 'runtime.resume';
export interface StudioRuntimeControlReceipt {
  version: 'studio-runtime-control/1';
  command: StudioRuntimeControl;
  backend: RuntimeSessionSummary['backend'];
  status: RuntimeSessionSummary['status'];
  sessionId: RuntimeSessionSummary['sessionId'] | null;
  generation: number;
  sequence: number;
  tick: number;
}

/** Live state already has its own publication port. Controls acknowledge only
 * scalar identity, avoiding an authoring snapshot after the clock is armed. */
export async function executeRuntimeControl(
  owner: Pick<StudioCommandRegistry, 'executeNativeLive'>,
  activeRoot: string | null,
  projectRoot: string,
  command: StudioRuntimeControl,
  input: Record<string, unknown>,
  isCurrent: () => boolean,
): Promise<StudioRuntimeControlReceipt> {
  if (!activeRoot || projectRoot !== activeRoot || !isCurrent())
    throw new Error('WORKSPACE_CHANGED');
  if (command !== 'runtime.pause' && command !== 'runtime.resume')
    throw new Error('RUNTIME_CONTROL_UNSUPPORTED');
  const state = await owner.executeNativeLive(command, input) as RuntimeSessionSummary;
  if (!isCurrent()) throw new Error('WORKSPACE_CHANGED');
  if (state.backend !== 'game-runtime' || typeof state.generation !== 'number' || typeof state.sequence !== 'number')
    throw new Error('RUNTIME_CONTROL_IDENTITY');
  return {
    version: 'studio-runtime-control/1', command, backend: state.backend,
    status: state.status, sessionId: state.sessionId ?? null,
    generation: state.generation, sequence: state.sequence, tick: state.tick,
  };
}
