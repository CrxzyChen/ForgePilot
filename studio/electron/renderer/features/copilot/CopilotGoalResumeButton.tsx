import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';

export function CopilotGoalResumeButton({
  turnRunning,
  connectionBusy = false,
  onError,
  onResume,
}: {
  turnRunning: boolean;
  connectionBusy?: boolean;
  onError: (message: string | null) => void;
  onResume: () => ReturnType<
    import('../../../contracts.ts').StudioDesktopApi['codex']['getState']
  >;
}) {
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const resume = async () => {
    if (inFlight.current || turnRunning || connectionBusy) return;
    inFlight.current = true;
    setPending(true);
    onError(null);
    const failed = (message: string) => {
      if (mounted.current)
        onError(
          `${message} Goal 尚未确认恢复；如轮次已启动，可在输入区停止，待轮次结束后重试。`,
        );
    };
    try {
      const result = await onResume();
      if (!result.ok) failed(result.error.message);
    } catch (error) {
      failed(error instanceof Error ? error.message : '继续请求失败。');
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  };
  return (
    <button
      data-copilot-resume-goal
      disabled={pending || turnRunning || connectionBusy}
      aria-busy={pending || connectionBusy}
      title={
        turnRunning
          ? '等待当前轮次结束；可在输入区停止。'
          : '按当前选择的模型和推理强度继续原 Goal，保留预算和使用记录。'
      }
      onClick={() => void resume()}
    >
      <Play />{' '}
      {connectionBusy
        ? '正在重连…'
        : pending
          ? '正在继续…'
          : turnRunning
            ? '等待当前轮次'
            : '继续'}
    </button>
  );
}
