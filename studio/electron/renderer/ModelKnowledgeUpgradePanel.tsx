import type { StudioChangeSet } from '../../contracts/commands/changesets.ts';
import { useEffect, useRef, useState } from 'react';
import type { planModelKnowledgeUpgrade } from '../../project/model-knowledge-plan.ts';

type Plan = ReturnType<typeof planModelKnowledgeUpgrade>;

export function ModelKnowledgeUpgradePanel({
  onProposed,
}: {
  onProposed: (change: StudioChangeSet) => void;
}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState<'preview' | 'propose' | null>(null);
  const [error, setError] = useState('');
  const busyRef = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const run = async (action: 'preview' | 'propose') => {
    if (busyRef.current || (action === 'propose' && !plan)) return;
    busyRef.current = true;
    const current = generation.current;
    setBusy(action);
    setError('');
    try {
      if (action === 'preview') {
        setPlan(null);
        const response = await window.aiGameStudio.workspace.execute(
          'project.model_knowledge.preview',
          {},
        );
        if (!response.ok) throw new Error(response.error.message);
        if (generation.current === current)
          setPlan(response.value.data as Plan);
      } else if (plan) {
        const response = await window.aiGameStudio.workspace.changeSets.propose(
          {
            summary: '补齐建模项目知识（保留自定义指令）',
            operations: [
              {
                command: 'project.model_knowledge.install',
                input: { expectedRevision: plan.revision },
              },
            ],
          },
        );
        if (!response.ok) throw new Error(response.error.message);
        if (generation.current === current) {
          setPlan(null);
          onProposed(response.value);
        }
      }
    } catch (reason) {
      if (generation.current === current) {
        setError(reason instanceof Error ? reason.message : String(reason));
        setPlan(null);
      }
    } finally {
      busyRef.current = false;
      if (generation.current === current) setBusy(null);
    }
  };
  const missing =
    plan?.files.filter((file) => file.status === 'missing').length ?? 0;
  return (
    <section
      className="settings-section model-knowledge-settings"
      aria-label="建模项目知识"
      aria-busy={!!busy}
    >
      <header className="settings-section-header">
        <div>
          <strong>建模项目知识</strong>
          <small>为旧项目补齐建模指引与 Skills，不覆盖自定义内容。</small>
        </div>
        <button
          type="button"
          className="settings-section-action"
          data-model-knowledge-preview
          disabled={!!busy}
          onClick={() => void run('preview')}
        >
          {busy === 'preview' ? '正在检查…' : plan ? '重新检查' : '预览升级'}
        </button>
      </header>
      <p className="settings-section-summary">
        预览不会修改文件。生成提案后，在源码管理中查看 Diff、批准和应用。
      </p>
      {error && (
        <p className="model-knowledge-error" role="alert">
          {error} 请重新检查。
        </p>
      )}
      {plan && (
        <>
          <ul className="model-knowledge-files">
            {plan.files.map((file) => (
              <li
                key={file.path}
                data-knowledge-path={file.path}
                data-knowledge-status={file.status}
              >
                <code>{file.path}</code>
                <span>
                  {file.status === 'missing'
                    ? '待新增'
                    : file.status === 'current'
                      ? '已匹配'
                      : '保留自定义内容'}
                </span>
              </li>
            ))}
          </ul>
          <output className="settings-section-summary">
            {missing ? `${missing} 个文件可补齐。` : '没有缺失文件。'}
            {plan.conflicts.length > 0 &&
              ` ${plan.conflicts.length} 个文件与模板不同，将保留原样，不代表已升级。`}
          </output>
          <button
            type="button"
            className="settings-section-action"
            data-model-knowledge-propose
            disabled={!!busy || !missing}
            onClick={() => void run('propose')}
          >
            {busy === 'propose' ? '正在生成提案…' : '生成提案'}
          </button>
        </>
      )}
    </section>
  );
}
