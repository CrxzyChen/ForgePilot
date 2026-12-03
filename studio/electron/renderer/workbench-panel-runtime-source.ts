import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';
import type { WorkbenchRuntimeStore } from './workbench-runtime-store.ts';

type PanelField = 'diagnostics' | 'pausedAt' | 'watches' | 'durationMs' | 'tick' |
  'memoryUsedBytes' | 'operations' | 'events' | 'timeline';
export type WorkbenchPanelRuntime = Partial<Pick<RuntimeSessionSummary, PanelField>> & {
  diagnosticCount: number;
};
const empty: readonly never[] = Object.freeze([]);
const fieldsFor = (panel: string): readonly PanelField[] => panel === 'debug'
  ? ['pausedAt', 'watches']
  : panel === 'profiler'
    ? ['durationMs', 'tick', 'memoryUsedBytes', 'operations', 'events']
    : panel === 'event-timeline' ? ['timeline'] : panel === 'problems' ? ['diagnostics'] : [];

/** The selected dock observes only displayed fields. The complete store still
 * receives every publication; selecting another panel reads its latest value. */
export function createWorkbenchPanelRuntimeSource(store: WorkbenchRuntimeStore, panel: string) {
  const fields = fieldsFor(panel);
  let previous: RuntimeSessionSummary | undefined;
  let selected: WorkbenchPanelRuntime | undefined;
  const field = (runtime: RuntimeSessionSummary, key: PanelField) => {
    const value = runtime[key];
    // Empty optional lists have the same visible state. Do not retain a caller's
    // mutable empty array as the cached value: it may later be populated in place.
    return (key === 'diagnostics' || key === 'watches' || key === 'timeline') &&
      (value === undefined || (Array.isArray(value) && value.length === 0)) ? empty : value;
  };
  const getSnapshot = (): WorkbenchPanelRuntime => {
    const current = store.getSnapshot();
    if (current === previous) return selected!;
    previous = current;
    const diagnosticCount = current.diagnostics?.length ?? 0;
    if (selected?.diagnosticCount === diagnosticCount && fields.every(key => {
      const next = field(current, key);
      // Mutable nested values keep the original publication-driven update
      // behavior, even when their object/array identity was reused by a caller.
      return (next === null || typeof next !== 'object' || next === empty) &&
        Object.is(selected![key], next);
    })) return selected;
    selected = { diagnosticCount, ...Object.fromEntries(fields.map(key => [key, field(current, key)])) };
    return selected;
  };
  getSnapshot();
  return {
    getSnapshot,
    subscribe(this: void, listener: () => void) {
      let observed = getSnapshot();
      return store.subscribe(() => {
        const next = getSnapshot();
        if (next !== observed) { observed = next; listener(); }
      });
    },
  };
}
