import type { CommandResult } from '../../contracts/commands/result.ts';
import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useEffect, useRef, useState } from 'react';

const unwrap = <T,>(r: CommandResult<T>) => {
  if (!r.ok) throw Error(r.error.message);
  return r.value;
};

/** Durable inverse transactions scoped to this editor's resource. Morph
 * migrations include their binding files and remain one indivisible inverse. */
export function AnimationHistory({
  path,
  sourceHash,
  disabled,
  onChanged,
}: {
  path: string;
  sourceHash: string | null;
  disabled: boolean;
  onChanged: (change?: StudioChangeSet) => Promise<void>;
}) {
  const api = window.aiGameStudio.workspace.changeSets;
  const [rows, setRows] = useState<StudioChangeSet[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  useEffect(() => {
    let alive = true,
      revision = 0;
    const load = async () => {
      const token = ++revision;
      try {
        const result = unwrap(await api.list());
        if (alive && token === revision) setRows(result);
      } catch (e) {
        if (alive && token === revision) setError(String(e));
      }
    };
    void load();
    const unsubscribe = api.onChanged(() => {
      void load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [api, path, sourceHash]);
  const history = rows
    .filter((r) => r.files.some((f) => f.path === path))
    .sort(
      (a, b) =>
        b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
  const depth = (row: StudioChangeSet): number | null => {
    const seen = new Set<string>();
    let current = row,
      count = 0;
    while (
      current.operations.length === 1 &&
      current.operations[0].command === 'change.rollback'
    ) {
      if (seen.has(current.id)) return null;
      seen.add(current.id);
      const target = rows.find((r) => r.id === current.operations[0].input.id);
      if (!target) return null;
      current = target;
      count++;
    }
    const morphMigration =
      current.operations.length === 1 &&
      current.operations[0].command === 'animation.morph.migrate' &&
      current.operations[0].input.morphPath === path;
    return (current.files.every((f) => f.path === path) || morphMigration) &&
      current.operations.every(
        (o) =>
          o.command.startsWith('animation.') ||
          [
            'project.file.write',
            'project.file.create',
            'project.file.delete',
          ].includes(o.command),
      )
      ? count
      : null;
  };
  const relevant = history.filter((r) => depth(r) !== null);
  const pending = relevant.find(
    (r) =>
      ['awaitingApproval', 'approved'].includes(r.status) &&
      r.operations[0]?.command === 'change.rollback',
  );
  const candidates = relevant.filter(
    (r) =>
      ['applied', 'tested'].includes(r.status) &&
      r.files.find((f) => f.path === path)?.afterHash === sourceHash,
  );
  const undoTarget = candidates.find((r) => depth(r)! % 2 === 0);
  const redoTarget = candidates.find((r) => depth(r)! % 2 === 1);
  const run = async (work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
      setRows(unwrap(await api.list()));
    } catch (e) {
      setError(String(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <details
      className="animation-history"
      open
      aria-label="动画编辑历史"
      aria-busy={busy}
    >
      <summary>编辑历史 · {relevant.length}</summary>
      {error && <p role="alert">{error}</p>}
      {pending ? (
        <>
          <p>反向变更已预览。确认后保存，外部修改会阻止应用。</p>
          <details>
            <summary>查看历史变更</summary>
            <pre>
              {pending.files
                .map(
                  (f) =>
                    `${f.path}\n${f.beforeText ?? '(不存在)'}\n→\n${f.afterText ?? '(删除)'}`,
                )
                .join('\n')}
            </pre>
          </details>
          <div className="model-part-actions">
            <button
              disabled={disabled || busy}
              onClick={() =>
                void run(async () => {
                  if (pending.status === 'awaitingApproval')
                    unwrap(
                      await api.approve(
                        pending.id,
                        pending.operations.map((o) => o.id),
                      ),
                    );
                  const applied = unwrap(await api.apply(pending.id));
                  await onChanged(applied);
                })
              }
            >
              确认历史变更
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  unwrap(await api.reject(pending.id));
                })
              }
            >
              取消历史变更
            </button>
          </div>
        </>
      ) : (
        <div className="model-part-actions">
          {[
            { target: undoTarget, label: '撤销' },
            { target: redoTarget, label: '重做' },
          ].map(({ target, label }) => (
            <button
              key={label}
              disabled={disabled || busy || !target}
              onClick={() =>
                target &&
                void run(async () => {
                  unwrap(
                    await api.proposeRollback({
                      id: target.id,
                      expectedProposalHash: target.proposalHash,
                      summary: `${label}动画编辑：${path}`,
                    }),
                  );
                })
              }
            >
              预览{label}
            </button>
          ))}
        </div>
      )}
      {!undoTarget && !redoTarget && !pending && (
        <p>没有与当前文件版本匹配的可撤销事务。</p>
      )}
      {relevant.slice(0, 8).map((r) => (
        <p key={r.id} title={r.id}>
          {r.summary} · {r.status}
        </p>
      ))}
    </details>
  );
}
