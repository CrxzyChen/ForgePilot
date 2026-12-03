import { useEffect, useMemo, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { WorkspaceSnapshot } from '../../workspace/workspace-types.ts';
import type { WorkbenchRuntimeStore } from './workbench-runtime-store.ts';
import { createWorkbenchRuntimeEffectsSource } from './workbench-runtime-effects-source.ts';
import { WorkbenchLegacyAudio } from './workbench-legacy-audio.ts';
import { useNativeStudioAudio } from './use-native-studio-audio.ts';

/** Keep live resources and audio consumption independent of the cold editor shell. */
export function WorkbenchRuntimeEffects({ store, root, buses, assetPreviews, setAssetPreviews, onError }: {
  store: WorkbenchRuntimeStore;
  root: string;
  buses: WorkspaceSnapshot['audioBuses'];
  assetPreviews: Record<string, string>;
  setAssetPreviews: Dispatch<SetStateAction<Record<string, string>>>;
  onError: (message: string) => void;
}) {
  const source = useMemo(() => createWorkbenchRuntimeEffectsSource(store, assetPreviews), [store, assetPreviews]);
  const runtime = useSyncExternalStore(source.subscribe, source.getSnapshot);
  const [legacyAudio] = useState(() => new WorkbenchLegacyAudio());
  useNativeStudioAudio(root, store, buses, onError);
  const projectedAssetPaths = runtime.projectedAssetPaths;
  const pendingPreviewPaths = useMemo(
    () => projectedAssetPaths.filter((path) => !/\.(glb|obj)$/iu.test(path) && !assetPreviews[path]),
    [assetPreviews, projectedAssetPaths],
  );
  const previewRequest = useMemo(
    () => pendingPreviewPaths.length ? {
      paths: pendingPreviewPaths,
      // Preserve snapshot-driven recovery after a failed or pending preview.
      // Completed lists keep a null request across ordinary Tick updates.
      revision: runtime.previewRevision,
    } : null,
    [pendingPreviewPaths, runtime.previewRevision],
  );
  useEffect(() => {
    for (const path of previewRequest?.paths ?? []) {
      void window.aiGameStudio.workspace.assetPreview(path).then((result) => {
        if (!result.ok) return;
        setAssetPreviews((current) => ({
          ...current,
          [path]: result.value.dataUrl,
        }));
      });
    }
  }, [previewRequest, setAssetPreviews]);

  const observationFramePath =
    runtime.observationFramePath;
  useEffect(() => {
    if (!observationFramePath || assetPreviews[observationFramePath]) return;
    void window.aiGameStudio.workspace
      .assetPreview(observationFramePath)
      .then((result) => {
        if (!result.ok) return;
        setAssetPreviews((current) => ({
          ...current,
          [observationFramePath]: result.value.dataUrl,
        }));
      });
  }, [assetPreviews, observationFramePath, setAssetPreviews]);

  useEffect(() => { legacyAudio.setBuses(buses); }, [buses, legacyAudio]);
  useEffect(() => {
    legacyAudio.update({ audioEvents: runtime.audioEvents, status: runtime.status }, assetPreviews, onError);
  }, [legacyAudio, assetPreviews, onError, runtime.audioEvents, runtime.status]);

  return null;
}
