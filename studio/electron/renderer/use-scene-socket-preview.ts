import { useEffect, useMemo, useState } from 'react';
import type { SceneDocument } from '../../contracts/scene-documents.ts';
import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import { projectEditorSocketSnapshot } from '../../animation/animation-socket-editor-projection.ts';

type Data = Parameters<typeof projectEditorSocketSnapshot>[1] & {
  path: string;
  scene: SceneDocument;
};
type State = { key: string; data?: Data; error?: string };
/** Discard late responses after scene changes; never display an unbound fallback
 * while a saved attachment is loading or has failed validation. */
export function useSceneSocketPreview(
  path: string | undefined,
  scene: SceneDocument | undefined,
  snapshot: RuntimeRenderSnapshot | null,
  refresh: number,
) {
  const [state, setState] = useState<State>({ key: '' });
  const hasSockets = scene?.objects.some(
    (o) =>
      o.enabled !== false &&
      o.components.some(
        (c) =>
          c.enabled !== false &&
          c.type === 'render:mesh3d' &&
          c.data.socketBinding !== undefined,
      ),
  );
  const sceneText = hasSockets ? JSON.stringify(scene) : '';
  const key = hasSockets ? JSON.stringify([path, sceneText, refresh]) : '';
  useEffect(() => {
    if (!key || !path) return;
    let cancelled = false;
    void window.aiGameStudio.workspace
      .execute('scene.sockets.read', { path })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) throw new Error(result.error.message);
        const data = result.value.data as Data;
        if (data.path !== path || JSON.stringify(data.scene) !== sceneText)
          throw new Error('场景已变化，请刷新挂点预览。');
        setState({ key, data });
      })
      .catch((reason) => {
        if (!cancelled) setState({ key, error: String(reason) });
      });
    return () => {
      cancelled = true;
    };
  }, [key, path, sceneText]);
  return useMemo(() => {
    if (!key || !snapshot) return { snapshot, status: 'idle' as const };
    if (state.key !== key)
      return { snapshot: null, status: 'loading' as const };
    if (state.error)
      return { snapshot: null, status: 'error' as const, error: state.error };
    try {
      return {
        snapshot: projectEditorSocketSnapshot(snapshot, state.data!),
        status: 'ready' as const,
      };
    } catch (reason) {
      return {
        snapshot: null,
        status: 'error' as const,
        error: String(reason),
      };
    }
  }, [key, snapshot, state]);
}
