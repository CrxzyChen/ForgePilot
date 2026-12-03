import { ArrowUp, Bot, Square } from 'lucide-react';
import type { CodexStudioState, CodexTurnMode } from '../codex-process-manager';
import { CopilotModelControls } from './CopilotModelControls';
import { DevelopmentPermissionControls } from './DevelopmentPermissionControls';

export function CopilotComposerToolbar({
  codex,
  mode,
  onModeChange,
  goalEnabled,
  sendDisabled,
  onSend,
  onStop,
}: {
  codex: CodexStudioState;
  mode: CodexTurnMode;
  onModeChange: (mode: CodexTurnMode) => void;
  goalEnabled: boolean;
  sendDisabled: boolean;
  onSend: () => void;
  onStop: () => void;
}) {
  const running = codex.activeTurn?.status === 'inProgress';
  return (
    <div className="copilot-composer-toolbar">
      <CopilotModelControls codex={codex} />
      <label className="composer-select composer-mode" title={`模式：${mode}`}>
        <Bot className="composer-select-icon" aria-hidden="true" />
        <select
          aria-label="Copilot 模式"
          title={`模式：${mode}`}
          value={mode}
          onChange={(event) =>
            onModeChange(event.target.value as CodexTurnMode)
          }
        >
          <option value="ask">Ask</option>
          <option value="plan">Plan</option>
          <option value="agent">Agent</option>
          <option value="goal" disabled={!goalEnabled}>
            Goal
          </option>
        </select>
      </label>
      <DevelopmentPermissionControls
        key={`composer:${codex.projectRoot}`}
        state={codex}
        variant="composer"
      />
      <button
        className="composer-submit"
        aria-label={running ? '停止' : '发送'}
        title={running ? '停止' : '发送'}
        disabled={!running && sendDisabled}
        onClick={running ? onStop : onSend}
      >
        {running ? <Square /> : <ArrowUp />}
      </button>
    </div>
  );
}
