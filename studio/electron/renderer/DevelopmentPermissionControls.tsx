import { useEffect, useId, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import type { CodexStudioState } from '../codex-process-manager';
import type { NativePermissionMode } from '../development-execution-policy.ts';

export function developmentPermissionLabel(
  state: CodexStudioState | null,
): string {
  return state?.permission === 'full-access'
    ? '完全访问'
    : state?.permission === 'auto-review'
      ? '自动审批'
      : state?.permission === 'read-only'
        ? '只读（原生配置）'
        : '请求批准';
}

export function DevelopmentPermissionControls({
  state,
  variant = 'settings',
}: {
  state: CodexStudioState | null;
  variant?: 'settings' | 'composer';
}) {
  return (
    <ScopedDevelopmentPermissionControls
      key={state?.threadId ?? 'no-thread'}
      state={state}
      variant={variant}
    />
  );
}

function ScopedDevelopmentPermissionControls({
  state,
  variant,
}: {
  state: CodexStudioState | null;
  variant: 'settings' | 'composer';
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const descriptionId = useId();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const compact = variant === 'composer';
  const running =
    state?.activeTurn?.status === 'inProgress' ||
    state?.goal?.status === 'active';
  const mode = state?.permission ?? 'on-request';
  const hint = busy
    ? '正在保存权限…'
    : running
      ? '请先停止当前开发再更改权限。'
      : !state?.projectRoot
        ? '请先打开项目。'
        : state?.permissionPending
          ? '所选 Codex 原生权限将在下一轮生效。'
          : '由 Codex 管理当前对话权限，显示服务端实际生效模式。';
  const scopeHint =
    '请求批准：工作区内正常开发，额外访问询问你；自动审批：Codex 审核额外请求；完全访问：不限制文件和网络访问。';
  async function change(next: NativePermissionMode) {
    if (!state?.projectRoot || inFlight.current || running || next === mode)
      return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const response = await window.aiGameStudio.codex.setPermission(next, {
        projectRoot: state.projectRoot,
        threadId: state.threadId ?? '',
      });
      if (!response.ok && mounted.current) setError(response.error.message);
    } catch {
      if (mounted.current) setError('权限保存失败，请检查 Studio 连接后重试。');
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <div
      data-development-permission-controls
      data-copilot-permission={compact ? '' : undefined}
      className={compact ? 'copilot-permission-control' : undefined}
      aria-busy={busy}
    >
      <label
        className={compact ? 'composer-select composer-permission' : undefined}
        title={`权限：${developmentPermissionLabel(state)} · ${hint} ${scopeHint}`}
      >
        {compact ? (
          <ShieldCheck className="composer-select-icon" aria-hidden="true" />
        ) : (
          <span>Codex 权限</span>
        )}
        <select
          aria-label="Codex 权限"
          aria-describedby={descriptionId}
          title={`权限：${developmentPermissionLabel(state)} · ${hint}`}
          value={mode}
          disabled={busy || running || !state?.threadId}
          onChange={(event) =>
            void change(event.target.value as NativePermissionMode)
          }
        >
          {mode === 'read-only' && (
            <option value="read-only" disabled>
              只读（原生配置）
            </option>
          )}
          <option value="on-request">请求批准</option>
          <option value="auto-review">自动审批</option>
          <option value="full-access">完全访问</option>
        </select>
      </label>
      <p
        id={descriptionId}
        className={compact ? 'copilot-permission-description' : undefined}
      >
        {hint} {scopeHint}
      </p>
      {compact && busy && <output>正在保存…</output>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
