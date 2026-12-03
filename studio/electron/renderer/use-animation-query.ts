import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import type { AnimationQueryCommand } from '../../contracts/commands/animation-queries.ts';
import type { AnimationCommandInputs } from '../../contracts/commands/animation-inputs.generated.ts';
import { useEffect, useRef, useState } from 'react';

/** Cancellation owns the request until the worker is reaped; late results never reach the editor. */
export function useAnimationQuery() {
  const api = window.aiGameStudio.workspace;
  const active = useRef<{ id: string; cancelled: boolean } | null>(null);
  const alive = useRef(true);
  const [phase, setPhase] = useState('');
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    alive.current = true;
    const unsubscribe = api.onAnimationQueryProgress((event) => {
      if (active.current?.id === event.requestId && !active.current.cancelled)
        setPhase(event.message);
    });
    return () => {
      alive.current = false;
      unsubscribe();
      const request = active.current;
      if (request) {
        request.cancelled = true;
        void api.cancelModelImportPreview(request.id).catch(() => {});
      }
    };
  }, [api]);
  const execute = async <C extends AnimationQueryCommand>(
    command: C,
    input: AnimationCommandInputs[C],
  ) => {
    if (active.current) throw Error('动画后台计算正在执行。');
    const request = { id: crypto.randomUUID(), cancelled: false };
    active.current = request;
    setPhase('启动后台计算…');
    setCancelling(false);
    try {
      const result = await api.animationQuery({
        requestId: request.id,
        command,
        input,
      });
      if (!alive.current || request.cancelled) throw Error('动画计算已取消。');
      if (!result.ok) throw Error(result.error.message);
      return result;
    } finally {
      if (active.current === request) active.current = null;
      if (alive.current) {
        setPhase('');
        setCancelling(false);
      }
    }
  };
  const propose = async (
    input: Parameters<typeof api.changeSets.propose>[0],
  ) => {
    if (active.current) throw Error('动画后台计算正在执行。');
    const request = { id: crypto.randomUUID(), cancelled: false };
    active.current = request;
    setPhase('正在校验动画提案…');
    setCancelling(false);
    try {
      const result = await api.changeSets.propose(input, request.id);
      if (!alive.current || request.cancelled) {
        // A completed proposal can race an editor close; retire it through the audit path.
        if (result.ok && result.value.status === 'awaitingApproval')
          await api.changeSets.reject(result.value.id);
        throw Error('动画提案已取消。');
      }
      if (!result.ok) throw Error(result.error.message);
      return result;
    } finally {
      if (active.current === request) active.current = null;
      if (alive.current) {
        setPhase('');
        setCancelling(false);
      }
    }
  };
  const approve = async (
    id: string,
    selectedOperationIds: string[],
    onState: (value: StudioChangeSet) => void,
  ) => {
    if (active.current) throw Error('动画后台计算正在执行。');
    const request = { id: crypto.randomUUID(), cancelled: false };
    active.current = request;
    setPhase('正在准备动画审批…');
    setCancelling(false);
    try {
      const result = await api.changeSets.requestApproval(
        id,
        selectedOperationIds,
        request.id,
      );
      // Preserve a completed approval if cancellation raced its response, but never apply it.
      if (result.ok && alive.current) onState(result.value);
      if (!alive.current || request.cancelled)
        throw Error('审批准备已取消，未应用变更。');
      if (!result.ok) throw Error(result.error.message);
      return result;
    } finally {
      if (active.current === request) active.current = null;
      if (alive.current) {
        setPhase('');
        setCancelling(false);
      }
    }
  };
  const cancel = async () => {
    const request = active.current;
    if (!request || request.cancelled) return;
    request.cancelled = true;
    setCancelling(true);
    setPhase('正在取消…');
    await api.cancelModelImportPreview(request.id);
  };
  return { execute, propose, approve, phase, cancelling, cancel };
}
