import { useEffect, useRef, useState } from 'react';
import { NativeUiView } from './native-ui-view.ts';
import { NativeUiViewV2 } from './native-ui-view-v2.ts';
import type { NativeUiViewSummaryV2 } from '../../contracts/native-ui-view-v2.ts';
import type { NativeUiInputEvent, NativeUiInputReply } from '../../contracts/native-ui-protocol.ts';
import { nativeUiCommandPort } from './native-ui-command-port.ts';
import './native-ui-surface.css';
import './native-ui-document-preview.css';

/** Inspect saved UI source in the active game session; activation is shown, not
 * converted into an undeclared gameplay action. */
export function NativeUiDocumentPreview({
  projectRoot,
  source,
  available,
  dirty,
  onError,
}: {
  projectRoot: string;
  source: string;
  available: boolean;
  dirty: boolean;
  onError: (message: string) => void;
}) {
  const report = useRef(onError);
  useEffect(() => {
    report.current = onError;
  }, [onError]);
  const root = useRef<HTMLDivElement>(null);
  const [requested, setRequested] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const active = requested && available && !dirty;
  useEffect(() => {
    if (!active || !root.current) return;
    const element = root.current;
    let disposed = false;
    let view: NativeUiView | NativeUiViewV2 | undefined;
    setStatus('正在加载界面…');
    setError('');
    const failed = (reason: unknown) => {
      report.current(String(reason));
      if (!disposed) {
        setError(String(reason));
        setStatus('预览失败');
      }
    };
    void (async () => {
      const execute = window.aiGameStudio.workspace.nativeUi.bind(
        window.aiGameStudio.workspace,
      );
      const result = await execute(projectRoot, 'runtime.ui.open', {
        source,
        viewport: [element.clientWidth, element.clientHeight],
      });
      if (!result.ok) throw Error(result.error.message);
      const token = (result.value as { token: string }).token;
      const port = nativeUiCommandPort(execute, projectRoot, token, window.aiGameStudio.workspace.subscribeNativeUi);
      if (disposed) {
        await port.close();
        return;
      }
      const hooks = {
        deliver: (_event: NativeUiInputEvent, reply: NativeUiInputReply) => {
          if (reply.routed.activated)
            setStatus(`已激活：${reply.routed.activated}`);
        },
        resetGameInput: () => {}, // Dedicated document preview has no game-input consumer.
        failed,
      };
      view = (result.value as {version?:string}).version === 'native-ui-view/2'
        ? new NativeUiViewV2(element, projectRoot, result.value as NativeUiViewSummaryV2, hooks)
        : new NativeUiView(element, port, hooks);
      await view.start();
      if (disposed) {
        await view.dispose();
        return;
      }
      view.observeViewport();
      setStatus('预览已就绪');
    })().catch(failed);
    return () => {
      disposed = true;
      void view?.dispose().catch((reason) => report.current(String(reason)));
    };
  }, [active, projectRoot, source]);
  return (
    <section
      className="native-ui-document-preview"
      aria-label="原生 UI 文档预览"
    >
      <div className="native-ui-document-toolbar">
        <button
          type="button"
          disabled={!available || dirty}
          aria-expanded={active}
          onClick={() => setRequested((value) => !value)}
        >
          {active ? '关闭界面预览' : '预览已保存界面'}
        </button>
        <output>
          {dirty
            ? '保存文档后预览'
            : !available
              ? '启动原生游戏运行时后预览'
              : active
                ? status
                : '交互检查 · 不派发玩法动作'}
        </output>
      </div>
      {active && (
        <>
          {error && (
            <p className="native-ui-document-error" role="alert">
              {error}
            </p>
          )}
          <div
            ref={root}
            className="native-ui-surface native-ui-document-surface"
          />
        </>
      )}
    </section>
  );
}
