import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { RuntimeSessionSummary } from '../../workspace/workspace-types.ts';
import type { WorkbenchRuntimeStore } from './workbench-runtime-store.ts';
import { createWorkbenchPanelRuntimeSource, type WorkbenchPanelRuntime } from './workbench-panel-runtime-source.ts';

export function useWorkbenchRuntime(store: WorkbenchRuntimeStore) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useWorkbenchRuntimeLifecycle(store: WorkbenchRuntimeStore) {
  return useSyncExternalStore(store.subscribeLifecycle, store.getLifecycle);
}

/** No DOM wrapper: retain the existing Studio layout and interaction structure. */
export function WorkbenchRuntimeView({ store, children }: {
  store: WorkbenchRuntimeStore;
  children: (runtime: RuntimeSessionSummary) => ReactNode;
}) {
  return children(useSyncExternalStore(store.subscribePresentation, store.getPresentationSnapshot));
}

export function WorkbenchRuntimePanelView({ store, panel, children }: {
  store: WorkbenchRuntimeStore;
  panel: string;
  children: (runtime: WorkbenchPanelRuntime) => ReactNode;
}) {
  const source = useMemo(() => createWorkbenchPanelRuntimeSource(store, panel), [store, panel]);
  return children(useSyncExternalStore(source.subscribe, source.getSnapshot));
}
