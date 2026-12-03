import { useEffect, useRef, useState } from 'react';
import type { NativeUiCatalog } from '../../contracts/compiled-project.ts';
import { NativeUiView } from './native-ui-view.ts';
import { NativeUiViewV2 } from './native-ui-view-v2.ts';
import type { NativeUiViewSummaryV2 } from '../../contracts/native-ui-view-v2.ts';
import { NativeUiGameInput } from './native-ui-game-input.ts';
import { nativeUiCommandPort } from './native-ui-command-port.ts';
import './native-ui-surface.css';
import './native-game-ui.css';

/** One Game-view owner per runtime generation. Catalog /3 explicitly chooses
 * the startup document; earlier catalogs retain opt-in document preview. */
export function NativeGameUi({
  projectRoot,
  onOwnership,
  onKey,
  onClick,
  onError,
}: {
  projectRoot: string;
  onOwnership: (active: boolean) => void;
  onKey: (code: string, pressed: boolean) => void;
  onClick: (point: [number, number]) => void;
  onError: (message: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onKey, onClick, onError });
  useEffect(() => {
    callbacks.current = { onKey, onClick, onError };
  });
  const [state, setState] = useState<'empty' | 'loading' | 'ready' | 'failed'>(
    'empty',
  );
  const [error, setError] = useState('');
  useEffect(() => {
    const element = root.current!;
    let disposed = false;
    let view: NativeUiView | NativeUiViewV2 | undefined;
    const input = new NativeUiGameInput(
      (code, pressed) => callbacks.current.onKey(code, pressed),
      (point) => callbacks.current.onClick(point),
    );
    const failed = (reason: unknown) => {
      if (disposed) return;
      setState('failed');
      setError(String(reason));
      callbacks.current.onError(String(reason));
    };
    void (async () => {
      const execute = window.aiGameStudio.workspace.nativeUi.bind(
        window.aiGameStudio.workspace,
      );
      const listing = await execute(projectRoot, 'runtime.ui.documents', {});
      if (disposed) return;
      if (!listing.ok) throw Error(listing.error.message);
      const catalog = listing.value as NativeUiCatalog;
      if (!catalog.entry) return;
      onOwnership(true);
      setState('loading');
      const opened = await execute(projectRoot, 'runtime.ui.open_document', {
        id: catalog.entry,
        viewport: [element.clientWidth, element.clientHeight],
      });
      if (!opened.ok) throw Error(opened.error.message);
      const port = nativeUiCommandPort(
        execute,
        projectRoot,
        (opened.value as { token: string }).token,
        window.aiGameStudio.workspace.subscribeNativeUi,
      );
      if (disposed) {
        await port.close();
        return;
      }
      const hooks = {
        deliver: input.deliver,
        gameKey: input.gameKey,
        resetGameInput: input.reset,
        failed,
      };
      view = (opened.value as {version?:string}).version === 'native-ui-view/2'
        ? new NativeUiViewV2(element, projectRoot, opened.value as NativeUiViewSummaryV2, hooks)
        : new NativeUiView(element, port, hooks);
      await view.start();
      if (disposed) {
        await view.dispose();
        return;
      }
      view.observeViewport();
      setState('ready');
    })().catch(failed);
    return () => {
      disposed = true;
      input.reset();
      onOwnership(false);
      void view
        ?.dispose()
        .catch((reason) => callbacks.current.onError(String(reason)));
    };
  }, [projectRoot, onOwnership]);
  return (
    <>
      <div
        ref={root}
        className="native-ui-surface native-game-ui"
        data-game-ui={state}
        aria-label="游戏界面"
      />
      {state === 'loading' && (
        <output className="native-game-ui-status">正在加载游戏界面…</output>
      )}
      {state === 'failed' && (
        <output className="native-game-ui-status" role="alert">
          游戏界面加载失败：{error}
        </output>
      )}
    </>
  );
}
