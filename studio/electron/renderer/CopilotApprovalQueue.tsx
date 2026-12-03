import { useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type CopilotApprovalItem = {
  id: string;
  title: string;
  scope: string;
  warning?: string;
  canAccept?: boolean;
  requiresReason?: boolean;
  details?: ReactNode;
  decide: (accept: boolean, reason: string) => Promise<void>;
};

export function CopilotApprovalQueue({
  items,
  onResolved,
}: {
  items: CopilotApprovalItem[];
  onResolved: (message: string) => void;
}) {
  if (!items.length) return null;
  return (
    <section
      className="copilot-approvals copilot-approval-queue"
      aria-label="待审批"
    >
      <header>
        <strong>待审批 · {items.length}</strong>
        <span>逐项确认</span>
      </header>
      <div className="copilot-approval-list">
        {items.map((item) => (
          <ApprovalCard key={item.id} item={item} onResolved={onResolved} />
        ))}
      </div>
    </section>
  );
}

function ApprovalCard({
  item,
  onResolved,
}: {
  item: CopilotApprovalItem;
  onResolved: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const inFlight = useRef(false);
  const decide = async (accept: boolean) => {
    if (inFlight.current || (accept && item.canAccept === false)) return;
    if (!accept && item.requiresReason && !rejecting) {
      setRejecting(true);
      return;
    }
    if (!accept && item.requiresReason && !reason.trim()) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await item.decide(accept, reason.trim());
      onResolved(
        `${accept ? '已批准' : '已拒绝'} · ${item.title}${reason.trim() ? ` · ${reason.trim()}` : ''}`,
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return (
    <article data-approval-id={item.id} aria-busy={busy}>
      <strong>{item.title}</strong>
      <p>{item.scope}</p>
      {item.warning && (
        <p className="copilot-approval-warning">{item.warning}</p>
      )}
      {item.details && (
        <details>
          <summary>查看详情</summary>
          {item.details}
        </details>
      )}
      {rejecting && (
        <textarea
          aria-label="拒绝原因"
          placeholder="说明需要修改的内容"
          value={reason}
          disabled={busy}
          onChange={(event) => setReason(event.target.value)}
        />
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button
          disabled={
            busy || (rejecting && item.requiresReason && !reason.trim())
          }
          onClick={() => void decide(false)}
        >
          {rejecting ? '确认拒绝' : '拒绝'}
        </button>
        {rejecting ? (
          <button disabled={busy} onClick={() => setRejecting(false)}>
            取消
          </button>
        ) : (
          <button
            disabled={busy || item.canAccept === false}
            onClick={() => void decide(true)}
          >
            {busy ? '处理中…' : '批准'}
          </button>
        )}
      </footer>
    </article>
  );
}
