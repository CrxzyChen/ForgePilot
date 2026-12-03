import { useCallback, useEffect, useRef, useState } from 'react';
import { Brain, Cpu } from 'lucide-react';
import type { CodexStudioState } from '../codex-process-manager.ts';
import { copilotGoalSelectionLock, describeCopilotRunningSelection } from '../copilot-model-selection.ts';

export function CopilotModelControls({ codex }: { codex: CodexStudioState }) {
  // Account epochs and project/thread changes own distinct transient UI state.
  // Unmounting the previous controls invalidates its asynchronous callbacks.
  const scope = JSON.stringify([
    codex.projectRoot,
    codex.threadId,
    codex.modelCatalog?.epoch,
  ]);
  return <ScopedCopilotModelControls key={scope} codex={codex} />;
}

function ScopedCopilotModelControls({ codex }: { codex: CodexStudioState }) {
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const firstOpen = useRef(true);
  const mounted = useRef(true);
  const catalog = codex.modelCatalog;
  const selected = codex.models.find((model) => model.model === codex.model);
  const efforts = selected?.supportedReasoningEfforts ?? [];
  const runningSelection = describeCopilotRunningSelection(codex.activeTurn);
  const selectionLock = copilotGoalSelectionLock(codex);
  const modelTitle = `${runningSelection ? '下一轮模型' : '模型'}：${selected?.displayName ?? codex.model ?? '未选择'}${selectionLock ? ` · ${selectionLock}` : ''}${runningSelection ? ` · ${runningSelection}` : ''}`;
  const effortTitle = `${runningSelection ? '下一轮推理' : '推理'}：${codex.reasoningEffort}${selectionLock ? ` · ${selectionLock}` : ''}`;
  const refresh = useCallback(async (mode: 'manual' | 'if-stale') => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    try {
      const result = await window.aiGameStudio.codex.refreshModels(mode);
      if (!result.ok && mounted.current) setError(result.error.message);
    } catch (failure) {
      if (mounted.current)
        setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      inFlight.current = false;
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const focus = () => {
      if (codex.account) void refresh('if-stale');
    };
    window.addEventListener('focus', focus);
    return () => {
      mounted.current = false;
      window.removeEventListener('focus', focus);
    };
  }, [codex.account, refresh]);
  const opening = () => {
    const mode = firstOpen.current ? 'manual' : 'if-stale';
    firstOpen.current = false;
    void refresh(mode);
  };
  const change = async (
    operation: Promise<
      { ok: true } | { ok: false; error: { message: string } }
    >,
  ) => {
    setError(null);
    try {
      const result = await operation;
      if (!result.ok && mounted.current) setError(result.error.message);
    } catch (failure) {
      if (mounted.current) setError(String(failure));
    }
  };
  return (
    <div className="copilot-model-controls" data-copilot-model-controls>
      <label className="composer-select composer-model" title={modelTitle}>
        <Cpu className="composer-select-icon" aria-hidden="true" />
        <select
          aria-label="Copilot 模型"
          value={codex.model ?? ''}
          disabled={!codex.account || !!selectionLock}
          title={modelTitle}
          onFocus={opening}
          onPointerDown={opening}
          onChange={(event) =>
            void change(
              window.aiGameStudio.codex.setModel(event.target.value, {
                projectRoot: codex.projectRoot ?? '',
                threadId: codex.threadId ?? '',
              }),
            )
          }
        >
          {!selected && (
            <option value={codex.model ?? ''}>
              {codex.model ? `${codex.model}（不可用）` : '请选择模型'}
            </option>
          )}
          {codex.models.map((model) => (
            <option key={model.model} value={model.model}>
              {model.displayName}
            </option>
          ))}
        </select>
      </label>
      <label className="composer-select composer-effort" title={effortTitle}>
        <Brain className="composer-select-icon" aria-hidden="true" />
        <select
          aria-label="Copilot 推理强度"
          value={codex.reasoningEffort}
          disabled={
            !codex.account ||
            !selected ||
            efforts.length === 0 ||
            !!selectionLock
          }
          title={effortTitle}
          onChange={(event) =>
            void change(
              window.aiGameStudio.codex.setReasoningEffort(event.target.value, {
                projectRoot: codex.projectRoot ?? '',
                threadId: codex.threadId ?? '',
              }),
            )
          }
        >
          {efforts.length === 0 && <option value="">无可调档位</option>}
          {efforts.map((option) => (
            <option key={option.reasoningEffort} value={option.reasoningEffort}>
              {option.reasoningEffort}
            </option>
          ))}
        </select>
      </label>
      {(error || catalog?.error || codex.modelSelectionNotice) && (
        <p role={error || catalog?.error ? 'alert' : 'status'}>
          {error || catalog?.error || codex.modelSelectionNotice}
        </p>
      )}
    </div>
  );
}
