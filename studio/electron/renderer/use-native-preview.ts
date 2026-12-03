import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { NativePreviewStatus } from '../../contracts/native-preview.ts';
import { isRenderQuality, type RenderQuality } from '../../contracts/render-quality.ts';

/** Scalar control state only; game frames never pass through React. */
export function useNativePreview(root: string) {
  const [state, setState] = useState<{
    root: string;
    value: NativePreviewStatus;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [quality, selectQuality] = useState<RenderQuality>(() => {
    const saved = localStorage.getItem('studio.nativeRenderQuality');
    return isRenderQuality(saved) ? saved : 'high';
  });
  function setQuality(value: RenderQuality) {
    localStorage.setItem('studio.nativeRenderQuality', value);
    selectQuality(value);
  }
  const current = useRef(root),
    operation = useRef(false),
    stopping = useRef(false),
    generation = useRef(0),
    poll = useRef<Promise<void> | null>(null);
  useLayoutEffect(() => {
    current.current = root;
  }, [root]);
  const status = state?.root === root ? state.value : null;
  useEffect(() => {
    let live = true;
    const refresh = async () => {
      if (!live || operation.current || stopping.current || poll.current)
        return;
      const request = (async () => {
        const result = await window.aiGameStudio.workspace.nativePreview(
          root,
          'player.preview.status',
        );
        if (live && current.current === root && result.ok)
          setState({ root, value: result.value });
      })();
      poll.current = request;
      try {
        await request;
      } catch {
        /* The next explicit operation reports connection failure. */
      } finally {
        if (poll.current === request) poll.current = null;
      }
    };
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 500);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [root]);
  const run = useCallback(
    async (
      action: 'start' | 'pause' | 'resume' | 'step' | 'restart' | 'stop',
      scene?: string,
      source?: import('../../contracts/source-handoff.ts').SourceHandoff,
    ) => {
      const stop = action === 'stop';
      if (stopping.current || (operation.current && !stop))
        throw Error('游戏预览操作尚未完成。');
      if (stop) stopping.current = true;
      else operation.current = true;
      const requestGeneration = ++generation.current;
      setBusy(true);
      if (action === 'start' || action === 'restart')
        setState({
          root,
          value: {
            version: 'native-preview/1',
            owner: null,
            status: 'preparing',
            tick: 0,
            scene: scene ?? null,
            projectRevision: null,
            requestedQuality: quality,
            renderQuality: null,
            error: null,
            forced: false,
            overloadObserved: false,
            processRetired: false,
            terminal: null,
          },
        });
      try {
        await poll.current;
        if (current.current !== root) throw Error('预览所属项目已切换。');
        const result = await window.aiGameStudio.workspace.nativePreview(
          root,
          `player.preview.${action}`,
          action === 'start' || action === 'restart' ? { ...(scene ? { scene } : {}), quality, ...(source ? { source } : {}) } : {},
        );
        if (
          !result.ok &&
          result.error.code === 'NATIVE_PREVIEW_CANCELLED' &&
          requestGeneration !== generation.current
        )
          return;
        if (!result.ok) {
          try {
            const latest=await window.aiGameStudio.workspace.nativePreview(root,'player.preview.status');
            if(latest.ok&&current.current===root&&requestGeneration===generation.current)setState({root,value:latest.value});
          } catch { /* Keep the original operation failure if refresh is unavailable. */ }
          throw Error(`${result.error.code}: ${result.error.message}`);
        }
        if (
          current.current === root &&
          requestGeneration === generation.current
        )
          setState({ root, value: result.value });
      } finally {
        if (stop) stopping.current = false;
        else operation.current = false;
        setBusy(operation.current || stopping.current);
      }
    },
    [root, quality],
  );
  return { status, busy, run, quality, setQuality };
}
