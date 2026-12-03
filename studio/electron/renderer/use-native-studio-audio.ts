import { useEffect, useRef } from 'react';
import type {
  WorkspaceSnapshot,
} from '../../workspace/workspace-types.ts';
import { nativeStudioAudio } from './native-studio-audio.ts';
import type { WorkbenchRuntimeStore } from './workbench-runtime-store.ts';

const emptyBuses: NonNullable<WorkspaceSnapshot['audioBuses']> = [];

/** Own the playback device for this project view, independently of render updates. */
export function useNativeStudioAudio(
  root: string,
  store: WorkbenchRuntimeStore,
  buses: WorkspaceSnapshot['audioBuses'],
  onError: (message: string) => void,
) {
  const publish = useRef<(() => void) | null>(null);
  const busSource = useRef(buses ?? emptyBuses);
  const report = useRef(onError);
  useEffect(() => {
    report.current = onError;
  }, [onError]);
  useEffect(() => {
    busSource.current = buses ?? emptyBuses;
    publish.current?.();
  }, [buses]);
  useEffect(() => {
    const player = nativeStudioAudio.acquire(root, (message) =>
      report.current(message),
    );
    let active = true;
    let previous: {
      snapshot: ReturnType<WorkbenchRuntimeStore['getSnapshot']>['nativeAudioSnapshot'];
      status: ReturnType<WorkbenchRuntimeStore['getSnapshot']>['status'];
      buses: typeof busSource.current;
    } | undefined;
    const deliver = () => {
      if (!active) return;
      const runtime = store.getSnapshot();
      const next = { snapshot: runtime.nativeAudioSnapshot, status: runtime.status, buses: busSource.current };
      if (previous?.snapshot === next.snapshot && previous?.status === next.status && previous?.buses === next.buses) return;
      player.update(next.snapshot, next.status, next.buses);
      previous = next;
    };
    // Reliable notifications must reach the owner before React batches renders.
    publish.current = deliver;
    const unsubscribe = store.subscribe(deliver);
    deliver();
    return () => {
      active = false;
      unsubscribe();
      publish.current = null;
      player.release();
    };
  }, [root, store]);
}
