import { activityText } from '../../../copilot-activity.ts';
import { useSyncExternalStore } from 'react';
import {
  Bot,
  Sparkles,
  ShieldCheck,
  MessageSquare,
  RotateCcw,
  Trash2,
  Square,
} from 'lucide-react';
import { developmentPermissionLabel } from '../../DevelopmentPermissionControls';
import type { CopilotSession } from './copilot-session.ts';
import { CopilotApprovalQueue, type CopilotApprovalItem } from '../../CopilotApprovalQueue.tsx';
import { CopilotMoreMenu } from '../../CopilotMoreMenu.tsx';
import { CopilotGoalStopButton } from './CopilotGoalStopButton.tsx';
import { CopilotGoalResumeButton } from './CopilotGoalResumeButton.tsx';
import { CopilotComposerToolbar } from '../../CopilotComposerToolbar.tsx';
import { CopilotAttachments } from './CopilotAttachments.tsx';
import { CopilotTranscript } from '../../CopilotTranscript';
import { CopilotMessage, CopilotPrompt } from './CopilotMessage.tsx';
import { CopilotProgressCard } from '../../CopilotProgressCard';
import { CopilotActivityRow, CopilotExecutionStatus } from '../../CopilotActivity';
import { copilotPlanPresentation, copilotTurnStatusLabels, completionWaitLabels } from '../../copilot-plan-presentation.ts';
const goalStatusLabels: Record<string, string> = {
  active: '执行中',
  paused: '已停止',
  blocked: '受阻',
  usageLimited: '用量受限',
  budgetLimited: '预算用尽',
  complete: '已完成',
};

const completionRunStatusLabels: Record<string, string> = {
  planned: '已规划',
  running: '运行中',
  waiting: '等待人工或外部结果',
  paused: '已暂停',
  stopping: '正在停止',
  stopped: '已停止并保留证据',
  succeeded: '已完成',
  failed: '已失败',
};

const planStatusLabels: Record<string, string> = {
  pending: '待执行',
  inProgress: '当前步骤',
  completed: '已完成',
};
const messageRoleLabels: Record<string, string> = {
  user: '你',
  assistant: 'Copilot',
  system: '系统',
  tool: '工具',
  activity: '工具活动',
  plan: '计划',
};
const messageStatusLabels: Record<string, string> = copilotTurnStatusLabels;

export function CopilotPanel({
  session: copilotSession,
  agentPreferences,
  onSend: sendToCodex,
  onLogin: loginCodex,
  onOpenPermissions: openDevelopmentPermissions,
}: {
  session: CopilotSession;
  agentPreferences: Record<string, unknown>;
  onSend: () => void;
  onLogin: () => void;
  onOpenPermissions: () => void;
}) {
  const {
    codex,
    copilotPrompt,
    copilotMode,
    copilotSendError,
    attachments,
    attachmentBusy,
    approvalReceipts,
    goalStopError,
    sending: copilotSending,
  } = useSyncExternalStore(
    copilotSession.subscribe,
    copilotSession.getSnapshot,
  );
  const actions = copilotSession.actionsFor(codex?.threadId ?? null);
  const project = { root: copilotSession.projectRoot };
  const setCopilotPrompt = copilotSession.setPrompt;
  const setCopilotMode = copilotSession.setMode;
  const setAttachments = copilotSession.setAttachments;
  const setAttachmentBusy = copilotSession.setAttachmentBusy;
  const setGoalStopError = copilotSession.setGoalError;
  const unwrap = <T,>(
    result: import('../../../../contracts/commands/result.ts').CommandResult<T>,
  ): T => {
    if (!result.ok)
      throw new Error(`${result.error.code}: ${result.error.message}`);
    return result.value;
  };
  const approvalItems: CopilotApprovalItem[] = (
    codex?.pendingApprovals ?? []
  ).map((approval) => ({
    id: 'codex:' + codex?.threadId + ':' + String(approval.id),
    title:
      approval.method.includes('command') || approval.method.includes('Command')
        ? '执行命令'
        : approval.method.includes('file') || approval.method.includes('File')
          ? '修改文件'
          : '工具请求',
    scope: approval.reason ?? approval.itemId ?? 'Codex 请求执行操作',
    canAccept: approval.canAccept,
    warning:
      approval.canAccept === false
        ? '需要完整表单或手动流程，不能直接批准。'
        : '批准仅适用于本次请求。',
    details: (
      <p>
        {approval.method}
        {approval.itemId ? ' · ' + approval.itemId : ''}
      </p>
    ),
    decide: async (accept: boolean) => {
      unwrap(
        await actions.decideApproval(
          approval.id,
          accept ? 'accept' : 'decline',
        ),
      );
    },
  }));
  const approvalQueue = (
    <CopilotApprovalQueue
      items={approvalItems}
      onResolved={(text) =>
        copilotSession.addApprovalReceipt(codex?.threadId ?? null, text)
      }
    />
  );
  const planPresentation = copilotPlanPresentation(codex);
  const goalStopping =
    codex?.completionRun?.threadId === codex?.threadId &&
    codex?.completionRun?.status === 'stopping';
  return (
    <div className="right-content copilot-content">
      <header>
        <Bot />
        <div>
          <strong>Codex Copilot</strong>
          <span>
            {codex?.account
              ? `${codex.status} · ${codex.model ?? '默认模型'}`
              : '未登录'}
          </span>
        </div>
        <CopilotMoreMenu
          onSettings={openDevelopmentPermissions}
          onLogout={() => void copilotSession.logout()}
        />
      </header>
      {!codex?.account ? (
        <>
          <div className="copilot-login">
            <Sparkles />
            <h2>让 Codex 进入这个项目</h2>
            <p>
              登录后，Codex 会读取项目的 AGENTS.md、Skills 和 Engine
              MCP，并通过可审查 ChangeSet 工作。
            </p>
            <button onClick={loginCodex}>使用 ChatGPT 登录</button>
            <small>
              <ShieldCheck /> 凭据由 Codex 管理，不写入游戏项目。
            </small>
          </div>
          {approvalQueue}
        </>
      ) : (
        <>
          <div className="copilot-threadbar">
            <select
              aria-label="Codex 项目对话"
              value={codex.threadId ?? ''}
              onChange={(event) =>
                void actions.selectConversation(event.target.value)
              }
            >
              {codex.threadId &&
                !codex.conversations.some(
                  (conversation) => conversation.id === codex.threadId,
                ) && <option value={codex.threadId}>当前项目对话</option>}
              {codex.conversations.map((conversation) => (
                <option key={conversation.id} value={conversation.id}>
                  {conversation.title}
                </option>
              ))}
            </select>
            <button
              title="新建项目对话"
              onClick={() => void actions.createConversation()}
            >
              + 对话
            </button>
          </div>
          <CopilotTranscript
            key={`conversation:${codex.threadId}`}
            firstEntryId={codex.transcript[0]?.id}
          >
            {(codex.history?.hasMore || codex.history?.loading) && (
              <button
                className="copilot-history-more"
                disabled={codex.history.loading}
                aria-busy={codex.history.loading}
                onClick={() => void actions.loadOlderHistory()}
              >
                {codex.history.loading ? '正在加载对话…' : '加载较早的对话'}
              </button>
            )}
            {codex.transcript
              .filter((entry) => entry.role !== 'plan')
              .map((entry) => (
                <article
                  key={entry.id}
                  data-role={entry.role}
                  data-transcript-entry={entry.id}
                >
                  <span>
                    {messageRoleLabels[entry.role] ?? entry.role}{' '}
                    {entry.status
                      ? `· ${messageStatusLabels[entry.status] ?? entry.status}`
                      : ''}
                  </span>
                  {entry.activity ? (
                    <CopilotActivityRow item={entry.activity} />
                  ) : entry.role === 'user' ? (
                    <CopilotPrompt text={entry.text} root={project.root} />
                  ) : (
                    <CopilotMessage text={entry.text} root={project.root} />
                  )}
                </article>
              ))}
            {codex.activeTurn ? (
              <article data-role="active">
                <span>
                  当前进展 · {copilotTurnStatusLabels[codex.activeTurn.status]}
                </span>
                {codex.activeTurn.mode !== 'goal' && (
                  <CopilotPrompt
                    text={codex.activeTurn.prompt}
                    root={project.root}
                  />
                )}
                {codex.activeTurn.feedback?.timeline?.length ? (
                  codex.activeTurn.feedback.timeline.map((entry) => {
                    const item = codex.activeTurn?.feedback?.items.find(
                      (item) => item.id === entry.id,
                    );
                    return entry.kind === 'message' ? (
                      <div key={entry.id} data-transcript-entry={entry.id}>
                        <CopilotMessage
                          text={entry.text ?? ''}
                          root={project.root}
                        />
                      </div>
                    ) : item ? (
                      <CopilotActivityRow key={entry.id} item={item} />
                    ) : null;
                  })
                ) : (
                  <>
                    {codex.activeTurn.text && (
                      <CopilotMessage
                        text={codex.activeTurn.text}
                        root={project.root}
                      />
                    )}
                    {codex.activeTurn.feedback?.items.map((item) => (
                      <CopilotActivityRow key={item.id} item={item} />
                    ))}
                  </>
                )}
                <CopilotExecutionStatus
                  feedback={codex.activeTurn.feedback}
                  status={codex.activeTurn.status}
                  waiting={codex.pendingApprovals.length > 0}
                />
                {codex.activeTurn.status !== 'inProgress' && (
                  <button
                    className="copilot-retry"
                    onClick={() => void actions.retryTurn()}
                  >
                    <RotateCcw /> 重试此请求
                  </button>
                )}
              </article>
            ) : codex.transcript.length === 0 ? (
              <div className="copilot-welcome">
                <MessageSquare />
                <p>
                  描述要制作、检查或修复的内容。可以附加当前文件、对象和诊断。
                </p>
              </div>
            ) : null}
            {approvalReceipts
              .filter((receipt) => receipt.threadId === codex.threadId)
              .map((receipt, index) => (
                <p className="copilot-approval-receipt" key={index}>
                  {receipt.text}
                </p>
              ))}
          </CopilotTranscript>
          {(codex.goal ||
            (agentPreferences.planVisible !== false &&
              codex.goalPlan.length > 0) ||
            (codex.activeTurn && codex.activeTurn.mode !== 'ask')) && (
            <CopilotProgressCard
              key={`progress:${codex.threadId}`}
              feedback={
                goalStopError?.key ===
                `${codex.threadId}:${codex.goal?.createdAt}` ? (
                  <p role="alert">{goalStopError.message}</p>
                ) : null
              }
              summary={
                <>
                  {codex.goal && (
                    <span>
                      Goal ·{' '}
                      {goalStopping
                        ? '正在停止'
                        : (goalStatusLabels[codex.goal.status] ??
                          codex.goal.status)}
                    </span>
                  )}
                  {agentPreferences.planVisible !== false && (
                    <span>Plan · {planPresentation.label}</span>
                  )}
                  {codex.goal && (
                    <span data-goal-authorization-status>
                      {developmentPermissionLabel(codex)}
                    </span>
                  )}
                  <small
                    title={
                      codex.goal?.objective ?? planPresentation.description
                    }
                  >
                    {codex.goal?.objective ??
                      planPresentation.steps.find(
                        (step) => step.status === 'inProgress',
                      )?.step ??
                      planPresentation.description}
                  </small>
                </>
              }
              actions={
                codex.goal ? (
                  <>
                    <button
                      data-development-permission-open
                      onClick={openDevelopmentPermissions}
                      title="查看 Codex 原生权限"
                    >
                      权限
                    </button>
                    {goalStopping || codex.goal.status === 'active' ? (
                      <CopilotGoalStopButton
                        onStop={actions.stopGoal}
                        key={`stop:${codex.threadId}:${codex.goal.createdAt}`}
                        retry={goalStopping}
                        onError={(message) =>
                          setGoalStopError(
                            message
                              ? {
                                  key: `${codex.threadId}:${codex.goal?.createdAt}`,
                                  message,
                                }
                              : null,
                          )
                        }
                      />
                    ) : codex.goal.status !== 'complete' ? (
                      <CopilotGoalResumeButton
                        onResume={actions.resumeGoal}
                        key={`resume:${codex.projectRoot}:${codex.threadId}:${codex.goal.createdAt}:${JSON.stringify(codex.account)}`}
                        connectionBusy={
                          codex.status === 'recovering' ||
                          codex.status === 'starting'
                        }
                        turnRunning={codex.activeTurn?.status === 'inProgress'}
                        onError={(message) =>
                          setGoalStopError(
                            message
                              ? {
                                  key: `${codex.threadId}:${codex.goal?.createdAt}`,
                                  message,
                                }
                              : null,
                          )
                        }
                      />
                    ) : null}
                    <button
                      className="danger"
                      disabled={
                        Boolean(codex.completionRun) &&
                        !['stopped', 'succeeded', 'failed'].includes(
                          codex.completionRun?.status ?? '',
                        )
                      }
                      title={
                        codex.completionRun &&
                        !['stopped', 'succeeded', 'failed'].includes(
                          codex.completionRun.status,
                        )
                          ? '请先停止或完成 Goal；移除只隐藏记录，不删除审计。'
                          : '从面板移除，保留审计和项目结果'
                      }
                      onClick={() => void actions.clearGoal()}
                    >
                      <Trash2 /> 移除
                    </button>
                  </>
                ) : codex.activeTurn?.status === 'inProgress' ? (
                  <button onClick={() => void actions.interruptTurn()}>
                    <Square /> 停止
                  </button>
                ) : codex.activeTurn &&
                  ['failed', 'interrupted'].includes(
                    codex.activeTurn.status,
                  ) ? (
                  <button onClick={() => void actions.retryTurn()}>
                    <RotateCcw /> 重试
                  </button>
                ) : null
              }
            >
              <section className="copilot-progress">
                {codex.goal && (
                  <article
                    className="copilot-running-goal"
                    data-status={goalStopping ? 'stopping' : codex.goal.status}
                  >
                    <header>
                      <span>GOAL</span>
                      <strong>
                        {goalStopping
                          ? '正在停止'
                          : (goalStatusLabels[codex.goal.status] ??
                            codex.goal.status)}
                      </strong>
                    </header>
                    <p>{codex.goal.objective}</p>
                    <p>Goal 沿用当前对话的 Codex 原生权限，不单独授权。</p>
                    <button
                      data-development-permission-details
                      onClick={openDevelopmentPermissions}
                    >
                      Codex 权限
                    </button>
                    {codex.completionRun && (
                      <dl className="copilot-completion-run">
                        <div>
                          <dt>恢复状态</dt>
                          <dd>
                            {completionRunStatusLabels[
                              codex.completionRun.status
                            ] ?? codex.completionRun.status}
                          </dd>
                        </div>
                        {codex.completionRun.activePlanStepId && (
                          <div>
                            <dt>当前等待</dt>
                            <dd>
                              {completionWaitLabels[
                                codex.completionRun.planSteps.find(
                                  (step) =>
                                    step.id ===
                                    codex.completionRun?.activePlanStepId,
                                )?.waitReason ?? ''
                              ] ?? '可继续执行'}
                            </dd>
                          </div>
                        )}
                        <div>
                          <dt>预算</dt>
                          <dd>
                            {codex.completionRun.budget.committed.toFixed(2)} /{' '}
                            {codex.completionRun.budget.limit > 0
                              ? codex.completionRun.budget.limit.toFixed(2)
                              : '不限额'}{' '}
                            {codex.completionRun.budget.currency}
                          </dd>
                        </div>
                        <div>
                          <dt>恢复点</dt>
                          <dd>#{codex.completionRun.checkpoint.sequence}</dd>
                        </div>
                      </dl>
                    )}
                    <small>
                      {codex.goal.tokensUsed}
                      {codex.goal.tokenBudget
                        ? ` / ${codex.goal.tokenBudget}`
                        : ''}{' '}
                      tokens · {codex.goal.timeUsedSeconds}s
                    </small>
                  </article>
                )}
                {agentPreferences.planVisible !== false &&
                  ((codex.activeTurn && codex.activeTurn.mode !== 'ask') ||
                    codex.goalPlan.length > 0) && (
                    <article
                      className="copilot-running-plan"
                      data-status={planPresentation.status}
                    >
                      <header>
                        <span>PLAN</span>
                        <strong title={planPresentation.description}>
                          {planPresentation.label}
                        </strong>
                      </header>
                      {planPresentation.steps.length > 0 ? (
                        <ol>
                          {planPresentation.steps.map((step, index) => (
                            <li
                              key={`${step.step}-${index}`}
                              data-status={step.status}
                            >
                              <span>{index + 1}</span>
                              <p>{step.step}</p>
                              <small>
                                {planStatusLabels[step.status] ?? step.status}
                              </small>
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p>{planPresentation.emptyMessage}</p>
                      )}
                    </article>
                  )}
              </section>
            </CopilotProgressCard>
          )}
          {approvalQueue}
          <div className="copilot-composer">
            {codex.status === 'error' && (
              <p
                className="copilot-send-error"
                data-copilot-connection-error
                role="alert"
              >
                Copilot 连接失败：
                {activityText(codex.error) || '没有返回详细原因。'}{' '}
                请先检查连接状态；保存未完成工作后可关闭并重新打开项目重试。
              </p>
            )}
            {copilotSendError && (
              <p className="copilot-send-error" role="alert">
                {copilotSendError}
              </p>
            )}
            <CopilotAttachments
              key={project.root}
              root={project.root}
              paths={attachments}
              onChange={setAttachments}
              onBusy={setAttachmentBusy}
            >
              <textarea
                value={copilotPrompt}
                onChange={(event) => setCopilotPrompt(event.target.value)}
                placeholder="向当前游戏项目提问或分配任务…"
              />
            </CopilotAttachments>
            <CopilotComposerToolbar
              codex={codex}
              mode={copilotMode}
              onModeChange={setCopilotMode}
              goalEnabled={agentPreferences.goalEnabled !== false}
              sendDisabled={
                !copilotPrompt.trim() || attachmentBusy || copilotSending
              }
              onSend={sendToCodex}
              onStop={() => void actions.interruptTurn()}
            />
          </div>
        </>
      )}
    </div>
  );
}
