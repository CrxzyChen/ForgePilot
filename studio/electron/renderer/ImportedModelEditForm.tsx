import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useRef, useState, type ReactNode } from 'react';

function unwrap<T>(result: CommandResult<T>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Human controls use the same revision-checked import overlay command as MCP. */
export function ImportedModelEditForm({
  importId,
  descriptorHash,
  id = '',
  value = '',
  kind = 'node.rename',
  disabled,
  custom,
}: {
  importId: string;
  descriptorHash: string;
  id?: string;
  value?: string;
  kind?: 'node.rename' | 'material.rename';
  disabled: boolean;
  custom?: {
    label: string;
    changed: boolean;
    expectedHash: string;
    fields: (locked: boolean) => ReactNode;
    operation: () => Record<string, unknown>;
    reset: () => void;
    resetOnApply?: boolean;
    destructive?: boolean;
  };
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [proposal, setProposal] = useState<StudioChangeSet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const label =
    custom?.label ?? (kind === 'node.rename' ? '部件名称' : '材质名称');
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const api = window.aiGameStudio.workspace.changeSets;
  return (
    <section
      aria-label={`导入${label}编辑`}
      data-import-change-id={proposal?.id}
    >
      {custom ? (
        custom.fields(disabled || busy || !!proposal)
      ) : (
        <label className="model-property">
          <span>{label}</span>
          <input
            aria-label={`导入${label}`}
            value={draft ?? value}
            maxLength={4096}
            disabled={disabled || busy || !!proposal}
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {proposal && (
        <output className="import-model-edit-status">
          {proposal.status === 'applied'
            ? '已保存覆盖层；发布资源后生效于游戏。'
            : '修改已校验，确认后保存覆盖层。'}{' '}
          · {proposal.files.length} 个文件
        </output>
      )}
      <div className="model-part-actions">
        {!proposal && (
          <button
            aria-label={`预览${label}修改`}
            disabled={
              disabled ||
              busy ||
              (custom ? !custom.changed : !draft?.trim() || draft === value)
            }
            onClick={() =>
              void run(async () => {
                setProposal(
                  unwrap(
                    await api.propose({
                      summary: `修改导入${label}`,
                      operations: [
                        {
                          command: 'model.import.edit',
                          input: {
                            importId,
                            expectedDescriptorHash:
                              custom?.expectedHash ?? descriptorHash,
                            operations: [
                              custom
                                ? custom.operation()
                                : { kind, id, value: draft },
                            ],
                          },
                        },
                      ],
                    }),
                  ),
                );
              })
            }
          >
            {busy ? '正在校验…' : '预览修改'}
          </button>
        )}
        {(proposal?.status === 'awaitingApproval' ||
          proposal?.status === 'approved') && (
          <>
            <button
              aria-label={`确认${label}修改`}
              className={custom?.destructive ? 'model-destructive' : undefined}
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  if (proposal.status === 'awaitingApproval')
                    setProposal(
                      unwrap(
                        await api.approve(
                          proposal.id,
                          proposal.operations.map((operation) => operation.id),
                        ),
                      ),
                    );
                  setProposal(unwrap(await api.apply(proposal.id)));
                  setDraft(null);
                  if (custom?.resetOnApply !== false) custom?.reset();
                })
              }
            >
              {busy ? '正在保存…' : '确认修改'}
            </button>
            <button
              aria-label={`取消${label}修改`}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.reject(proposal.id));
                  setProposal(null);
                })
              }
            >
              取消
            </button>
          </>
        )}
        {proposal?.status === 'applied' && (
          <>
            <button
              aria-label={`继续编辑${label}`}
              disabled={disabled || busy}
              onClick={() => {
                setProposal(null);
                setDraft(null);
                custom?.reset();
              }}
            >
              继续编辑
            </button>
            <button
              aria-label={`撤销${label}修改`}
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.rollback(proposal.id));
                  setProposal(null);
                  setDraft(null);
                  custom?.reset();
                })
              }
            >
              {busy ? '正在撤销…' : '撤销本次修改'}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
