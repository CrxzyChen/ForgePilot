import { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';

export function CredentialDeleteButton({
  onDelete,
}: {
  onDelete: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  useEffect(() => {
    if (!confirming && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [confirming]);
  async function remove() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await onDelete();
    } catch {
      setError('删除失败，请重试。');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="credential-delete-actions">
      <button
        ref={trigger}
        hidden={confirming}
        onClick={() => {
          setError(null);
          setConfirming(true);
        }}
      >
        <Trash2 /> 删除
      </button>
      {confirming && (
        <>
          <small>删除后，引用此凭证的任务将无法运行。</small>
          <button
            disabled={busy}
            onClick={() => {
              setConfirming(false);
              setError(null);
              restoreFocus.current = true;
            }}
          >
            取消
          </button>
          <button
            disabled={busy}
            aria-busy={busy}
            onClick={() => void remove()}
          >
            {busy ? '正在删除…' : '确认删除'}
          </button>
        </>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
