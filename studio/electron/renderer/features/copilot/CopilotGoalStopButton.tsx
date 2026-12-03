import { useEffect, useRef, useState } from 'react';
import { Square } from 'lucide-react';

export function CopilotGoalStopButton({
  retry,
  onError,
  onStop,
}: {
  retry: boolean;
  onError: (message: string | null) => void;
  onStop: () => ReturnType<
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
  const stop = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    onError(null);
    try {
      const result = await onStop();
      if (mounted.current && !result.ok)
        onError(`${result.error.message} 可重试停止确认；任务尚未确认退出。`);
    } catch (error) {
      if (mounted.current)
        onError(
          error instanceof Error ? error.message : '停止请求失败，请重试。',
        );
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(false);
    }
  };
  return (
    <button
      data-copilot-stop-goal
      disabled={pending}
      aria-busy={pending}
      onClick={() => void stop()}
      title="等待当前 Goal 的任务确认退出；不会删除结果或审计。"
    >
      <Square /> {pending ? '正在停止…' : retry ? '重试停止确认' : '停止'}
    </button>
  );
}
