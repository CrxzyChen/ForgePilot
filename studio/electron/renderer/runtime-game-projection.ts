import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';
import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';

/** A missing native frame must not be replaced by an unrelated editor preview. */
export function runtimeGameProjection(
  runtime: Pick<RuntimeSessionSummary, 'backend' | 'renderSnapshot'>,
  _editor: RuntimeRenderSnapshot | null | undefined,
) {
  return runtime.renderSnapshot;
}
