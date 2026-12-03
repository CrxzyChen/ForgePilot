import { engineMcpLaunch } from './engine-mcp-launch.ts';
import { EventEmitter } from 'node:events';
import type { DevelopmentPolicy } from '../settings/development-policy-service.ts';
import { developmentExecutionPolicy, nativePermissionConfig, permissionFromCodex, type DevelopmentPermission, type NativePermissionMode } from './development-execution-policy.ts';
import { prepareCopilotProjectInput, type CopilotProjectAttachment } from './copilot-project-input.ts';
type PreparedCopilotInput = Awaited<
  ReturnType<typeof prepareCopilotProjectInput>
>;
import { readCopilotThreadPreference, writeCopilotThreadPreference, preferenceMatchesServer } from './copilot-thread-preferences.ts';
import { reconcileCopilotThreadConfiguration, type CopilotThreadConfiguration } from './copilot-thread-configuration.ts';
import { selectCopilotModel, copilotGoalSelectionLock, assertCopilotEffort, assertCopilotInputModalities, reconcileCopilotSelection, captureCopilotTurnSelection, shouldRefreshCopilotCatalog, type CopilotTurnSelection } from './copilot-model-selection.ts';
import { stopCapturedCodexGoal } from './codex-goal-stop.ts';
import { createMcpThreadBinding, bindMcpThread } from '../workspace/mcp-thread-binding.ts';
import { projectActivity, reduceFeedback, type CopilotFeedback, type CopilotActivity } from './copilot-activity.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import type { ServerRequest } from '../../generated/codex-app-server/ServerRequest.ts';
import type { Account } from '../../generated/codex-app-server/v2/Account.ts';
import type { GetAccountResponse } from '../../generated/codex-app-server/v2/GetAccountResponse.ts';
import type { LoginAccountResponse } from '../../generated/codex-app-server/v2/LoginAccountResponse.ts';
import type { Model } from '../../generated/codex-app-server/v2/Model.ts';
import type { Thread } from '../../generated/codex-app-server/v2/Thread.ts';
import type { ThreadGoal } from '../../generated/codex-app-server/v2/ThreadGoal.ts';
import type { ThreadGoalStatus } from '../../generated/codex-app-server/v2/ThreadGoalStatus.ts';
import type { ThreadListResponse } from '../../generated/codex-app-server/v2/ThreadListResponse.ts';
import type { ThreadTurnsListResponse } from '../../generated/codex-app-server/v2/ThreadTurnsListResponse.ts';
import type { Turn } from '../../generated/codex-app-server/v2/Turn.ts';
import type { ThreadGoalGetResponse } from '../../generated/codex-app-server/v2/ThreadGoalGetResponse.ts';
import type { ThreadGoalSetResponse } from '../../generated/codex-app-server/v2/ThreadGoalSetResponse.ts';
import type { ThreadGoalClearResponse } from '../../generated/codex-app-server/v2/ThreadGoalClearResponse.ts';
import type { JsonValue } from '../../generated/codex-app-server/serde_json/JsonValue.ts';
import type { McpServerElicitationRequestParams } from '../../generated/codex-app-server/v2/McpServerElicitationRequestParams.ts';
import { CodexAppServerClient } from '../server/codex-app-server-client.ts';
import { resolveBundledCodexSidecar, type CodexSidecarLaunch } from '../server/codex-sidecar-resolver.ts';
import type { CompletionRun } from '../workspace/completion-run-service.ts';

export type CodexProcessStatus =
  | 'stopped'
  | 'starting'
  | 'ready'
  | 'authenticating'
  | 'recovering'
  | 'error';

export type CodexApproval = {
  id: string | number;
  method: ServerRequest['method'];
  reason: string | null;
  itemId: string | null;
  canAccept?: boolean;
  permissions?: import('../../generated/codex-app-server/v2/RequestPermissionProfile.ts').RequestPermissionProfile;
  elicitation?: McpServerElicitationRequestParams;
};

export type CodexTurnMode = 'ask' | 'plan' | 'agent' | 'goal';

export type CodexPlanStep = {
  step: string;
  status: 'pending' | 'inProgress' | 'completed';
};

export type CodexTurnState = {
  id: string;
  mode: CodexTurnMode;
  prompt: string;
  /** Requested configuration, not a claim of server-confirmed effective values. */
  requestSelection?: CopilotTurnSelection | null;
  status: 'inProgress' | 'completed' | 'interrupted' | 'failed';
  text: string;
  activities: string[];
  feedback?: CopilotFeedback;
  plan: CodexPlanStep[];
  diff: string;
  usage: null | {
    totalTokens: number;
    inputTokens: number;
    cachedInputTokens: number;
    outputTokens: number;
    reasoningOutputTokens: number;
    modelContextWindow: number | null;
  };
  error: string | null;
};

export type CodexConversationSummary = {
  id: string;
  title: string;
  preview: string;
  updatedAt: number;
  status: string;
};

export type CodexTranscriptEntry = {
  activity?: CopilotActivity;
  id: string;
  role: 'user' | 'assistant' | 'plan' | 'activity';
  text: string;
  status: string | null;
};

export type CodexStudioState = {
  status: CodexProcessStatus;
  projectRoot: string | null;
  version: string | null;
  account: Account | null;
  requiresOpenaiAuth: boolean;
  threadId: string | null;
  model: string | null;
  threadConfiguration?: CopilotThreadConfiguration | null;
  models: Array<
    Pick<
      Model,
      | 'id'
      | 'model'
      | 'displayName'
      | 'isDefault'
      | 'supportedReasoningEfforts'
      | 'defaultReasoningEffort'
    >
  >;
  reasoningEffort: string;
  modelSelectionNotice?: string | null;
  modelCatalog?: {
    status:
      | 'loading'
      | 'fresh'
      | 'stale'
      | 'error'
      | 'unauthenticated'
      | 'empty';
    epoch: number;
    revision: number;
    fetchedAt: number | null;
    error: string | null;
    models: Model[];
    source: 'codex-app-server/model/list';
  };
  permission: DevelopmentPermission;
  permissionPending?: boolean;
  developmentPolicy?: DevelopmentPolicy;
  conversations: CodexConversationSummary[];
  transcript: CodexTranscriptEntry[];
  history?: { hasMore: boolean; loading: boolean };
  goal: ThreadGoal | null;
  goalPlan: CodexPlanStep[];
  completionRun: CompletionRun | null;
  mcpServers: Array<{
    name: string;
    status: string | null;
    toolCount: number;
  }>;
  pendingApprovals: CodexApproval[];
  lastEvent: string | null;
  activeTurn: CodexTurnState | null;
  error: string | null;
};

export type CodexProcessManagerOptions = {
  applicationRoot: string;
  runtimeExecutable?: string;
  resolveLaunch?: () => CodexSidecarLaunch;
};

type AssetBrokerConnection = { url: string; token: string };

function initialState(): CodexStudioState {
  return {
    status: 'stopped',
    projectRoot: null,
    version: null,
    account: null,
    requiresOpenaiAuth: false,
    threadId: null,
    model: null,
    models: [],
    reasoningEffort: 'medium',
    permission: 'on-request',
    conversations: [],
    transcript: [],
    goal: null,
    goalPlan: [],
    completionRun: null,
    mcpServers: [],
    pendingApprovals: [],
    lastEvent: null,
    activeTurn: null,
    error: null,
  };
}

function normalizePlanStatus(
  value: string,
  step: string,
): CodexPlanStep['status'] {
  const status = value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/gu, '');
  if (
    ['completed', 'complete', 'done', 'finished', '已完成', '完成'].includes(
      status,
    )
  )
    return 'completed';
  if (['inprogress', 'active', 'current', '执行中', '进行中'].includes(status))
    return 'inProgress';
  // Explicit protocol states always win; a task named "完成验收" is not done.
  if (status) return 'pending';
  if (
    /(?:[（(](?:已完成|completed|done)[）)]|[✓✅])\s*(?:→|->)?\s*$/iu.test(step)
  )
    return 'completed';
  if (
    /(?:[（(](?:执行中|进行中|in[\s_-]*progress)[）)]|🚧)\s*(?:→|->)?\s*$/iu.test(
      step,
    )
  )
    return 'inProgress';
  return 'pending';
}

function cleanPlanStep(step: string): string {
  return step
    .replace(/\s*(?:→|->)\s*$/u, '')
    .replace(
      /\s*(?:\((?:已完成|执行中|进行中|待执行)\)|（(?:已完成|执行中|进行中|待执行)）)\s*$/u,
      '',
    )
    .trim()
    .slice(0, 400);
}

function deduplicatePlanSteps(entries: CodexPlanStep[]): CodexPlanStep[] {
  const result: CodexPlanStep[] = [];
  const indexByStep = new Map<string, number>();
  for (const entry of entries) {
    if (!entry.step) continue;
    const existingIndex = indexByStep.get(entry.step);
    if (existingIndex === undefined) {
      indexByStep.set(entry.step, result.length);
      result.push(entry);
    } else {
      // A later repeated plan block is newer and may carry updated statuses.
      result[existingIndex] = entry;
    }
  }
  return result.slice(0, 12);
}

export function deriveStudioPlanFromText(text: string): CodexPlanStep[] {
  const markerMatches = [
    ...text.matchAll(/(?:^|\n)\s*STUDIO_PLAN\s*:?\s*(?:\n|$)/giu),
  ];
  const cueIndex = Math.max(
    text.lastIndexOf('当前持续计划'),
    text.lastIndexOf('当前执行计划'),
    text.lastIndexOf('当前计划'),
  );
  const marker = markerMatches.at(-1);
  if (!marker && cueIndex < 0) return [];
  const remainder = marker
    ? text.slice((marker.index ?? 0) + marker[0].length)
    : text.slice(cueIndex);
  // A marked plan is one contiguous list, not every checkbox later in prose.
  const planLines: string[] = [];
  if (marker) {
    for (const line of remainder.split(/\r?\n/u)) {
      if (!/^\s*(?:[-*]|\d+[.)、])\s+/u.test(line)) break;
      planLines.push(line);
    }
  }
  const segment = marker ? planLines.join('\n') : remainder;
  const checked = [
    ...segment.matchAll(/^\s*(?:[-*]|\d+[.)、])\s*\[([^\]]+)\]\s+(.+?)\s*$/gmu),
  ].map((match) => ({
    step: cleanPlanStep(match[2] ?? ''),
    status: normalizePlanStatus(match[1] ?? '', match[2] ?? ''),
  }));
  if (checked.length > 0) return deduplicatePlanSteps(checked);

  const circled = [
    ...segment.matchAll(/[①②③④⑤⑥⑦⑧⑨⑩]\s*([\s\S]*?)(?=[①②③④⑤⑥⑦⑧⑨⑩]|$)/gu),
  ].map((match) => {
    const raw = (match[1] ?? '').replace(/^\s*(?:→|->)\s*/u, '').trim();
    return {
      step: cleanPlanStep(raw),
      status: normalizePlanStatus('', raw),
    };
  });
  if (circled.length > 0) return deduplicatePlanSteps(circled);

  return deduplicatePlanSteps(
    [...segment.matchAll(/^\s*\d+[.)、]\s+(.+?)\s*$/gmu)]
      .map((match) => {
        const raw = match[1] ?? '';
        return {
          step: cleanPlanStep(raw),
          status: normalizePlanStatus('', raw),
        };
      })
      .filter((entry) => entry.step),
  );
}

export class StudioAgentMessageStream {
  readonly #messages = new Map<string, { text: string; completed: boolean }>();

  append(itemId: string, delta: string): void {
    const previous = this.#messages.get(itemId);
    this.#messages.set(itemId, {
      text: `${previous?.text ?? ''}${delta}`,
      completed: false,
    });
  }

  complete(itemId: string, text: string): void {
    this.#messages.set(itemId, { text, completed: true });
  }

  snapshot(): { text: string; plan: CodexPlanStep[] } {
    const messages = [...this.#messages.values()];
    let plan: CodexPlanStep[] = [];
    for (const message of messages) {
      // Do not checkpoint partially streamed titles on every token.
      const text = message.completed
        ? message.text
        : message.text.slice(0, message.text.lastIndexOf('\n') + 1);
      const candidate = deriveStudioPlanFromText(text);
      if (candidate.length) plan = candidate;
    }
    return { text: messages.map((message) => message.text).join('\n\n'), plan };
  }
}

function initialGoalPlan(): CodexPlanStep[] {
  return [
    { step: '检查项目基线并建立任务计划', status: 'inProgress' },
    { step: '通过 ChangeSet 实现计划内容', status: 'pending' },
    { step: '运行测试、调试并修复问题', status: 'pending' },
    { step: '构建发布包并完成验收', status: 'pending' },
  ];
}

export class CodexProcessManager {
  readonly events = new EventEmitter();
  readonly #options: CodexProcessManagerOptions;
  #client: CodexAppServerClient | null = null;
  #state = initialState();
  #generation = 0;
  #conversationRequest = 0;
  #stopping = false;
  #restartAttempted = false;
  #mcpEnabled = true;
  #projectSkillsEnabled = true;
  #assetBrokerConnection: AssetBrokerConnection | null = null;
  #messageStream = new StudioAgentMessageStream();
  #turnSubmission: object | null = null;
  #goalControlEpoch = 0;
  #requestedTurn: {
    mode: CodexTurnMode;
    prompt: string;
    selection: CopilotTurnSelection;
    input: PreparedCopilotInput;
  } | null = null;
  // Keep image bytes out of renderer state and retain only the latest submitted turn.
  #turnInputSnapshot: {
    threadId: string;
    projectRoot: string;
    turnId: string;
    value: PreparedCopilotInput;
  } | null = null;
  #historyThreadId: string | null = null;
  #historyTurns: Turn[] = [];
  #historyCursor: string | null = null;
  #historyLoaded = false;
  #historyLoadingOlder = false;
  #historyRefresh = 0;
  #catalogEpoch = 0;
  #catalogRevision = 0;
  #catalogFlight: Promise<void> | null = null;
  #accountRefresh: {
    generation: number;
    client: CodexAppServerClient;
    promise: Promise<void>;
  } | null = null;
  #defaultReasoningEffort = 'medium';

  #invalidateModelCatalog(): void {
    this.#conversationRequest++;
    this.#patch({ threadConfiguration: null });
    this.#turnSubmission = null;
    this.#requestedTurn = null;
    this.#turnInputSnapshot = null;
    this.#catalogEpoch++;
    this.#catalogFlight = null;
    this.#patch({
      models: [],
      modelCatalog: {
        status: 'unauthenticated',
        epoch: this.#catalogEpoch,
        revision: this.#catalogRevision,
        fetchedAt: null,
        error: null,
        models: [],
        source: 'codex-app-server/model/list',
      },
    });
  }

  async refreshModels(
    mode: 'manual' | 'if-stale' = 'manual',
  ): Promise<CodexStudioState> {
    if (mode !== 'manual' && mode !== 'if-stale')
      throw new Error('无效的 Codex 目录刷新方式。');
    if (shouldRefreshCopilotCatalog(this.#state.modelCatalog, mode))
      await this.#refreshModels(this.#generation);
    return this.getState();
  }

  constructor(options: CodexProcessManagerOptions) {
    this.#options = options;
  }

  getState(): CodexStudioState {
    const state = structuredClone(this.#state);
    if (
      state.modelCatalog?.status === 'fresh' &&
      shouldRefreshCopilotCatalog(state.modelCatalog, 'if-stale')
    )
      state.modelCatalog.status = 'stale';
    return state;
  }

  setCompletionRunSnapshot(run: CompletionRun | null): void {
    this.#state = {
      ...this.#state,
      completionRun: run ? structuredClone(run) : null,
    };
  }

  setAssetBrokerConnection(connection: AssetBrokerConnection | null): void {
    this.#assetBrokerConnection = connection ? { ...connection } : null;
  }

  async start(projectRoot: string): Promise<CodexStudioState> {
    await this.stop();
    const generation = ++this.#generation;
    this.#stopping = false;
    this.#restartAttempted = false;
    return this.#startGeneration(projectRoot, generation);
  }

  async loginChatGpt(): Promise<{ loginId: string; authUrl: string }> {
    const client = this.#requireClient();
    this.#patch({ status: 'authenticating', error: null });
    const login = await client.request<LoginAccountResponse>(
      'account/login/start',
      { type: 'chatgpt' },
    );
    if (login.type !== 'chatgpt') {
      throw new Error('Codex App Server 未返回 ChatGPT 登录流程。');
    }
    return { loginId: login.loginId, authUrl: login.authUrl };
  }

  async logout(): Promise<CodexStudioState> {
    const client = this.#requireClient();
    this.#invalidateModelCatalog();
    this.#patch({ account: null });
    await client.request('account/logout', undefined);
    this.#patch({
      account: null,
      threadId: null,
      status: 'ready',
      conversations: [],
      transcript: [],
      goal: null,
      goalPlan: [],
    });
    return this.getState();
  }

  async startTurn(
    mode: CodexTurnMode,
    prompt: string,
    attachments: readonly CopilotProjectAttachment[] = [],
    goalTokenBudget?: number | null,
  ): Promise<CodexStudioState> {
    return this.#submitTurn(
      mode,
      prompt,
      undefined,
      attachments,
      undefined,
      goalTokenBudget,
    );
  }

  async #submitTurn(
    mode: CodexTurnMode,
    prompt: string,
    retrySelection?: CopilotTurnSelection,
    attachments: readonly CopilotProjectAttachment[] = [],
    retryInput?: PreparedCopilotInput,
    goalTokenBudget?: number | null,
  ): Promise<CodexStudioState> {
    const client = this.#requireClient();
    const threadId = this.#state.threadId;
    if (!threadId || !this.#state.account) {
      throw new Error('请先登录并等待项目 Codex 线程就绪。');
    }
    if (this.#state.threadConfiguration?.threadId !== threadId)
      throw new Error('请等待当前会话的 OpenAI 模型配置完成确认。');
    if (
      this.#turnSubmission ||
      this.#state.activeTurn?.status === 'inProgress'
    ) {
      throw new Error('当前已有 Codex turn 正在执行。');
    }
    const trimmed = prompt.trim();
    if (
      goalTokenBudget != null &&
      (!Number.isSafeInteger(goalTokenBudget) || goalTokenBudget <= 0)
    )
      throw new Error('Goal token budget 必须为正整数。');
    if (!trimmed || trimmed.length > 20_000) {
      throw new Error('Codex 请求必须为 1–20000 个字符。');
    }
    const turnSelection = captureCopilotTurnSelection(
      this.#state.models,
      retrySelection?.model ?? this.#state.model,
      retrySelection
        ? (retrySelection.effort ?? '')
        : this.#state.reasoningEffort,
      retrySelection?.catalogRevision ??
        this.#state.modelCatalog?.revision ??
        0,
    );
    assertCopilotInputModalities(
      this.#state.modelCatalog?.models.find(
        (model) => model.model === turnSelection.model,
      ) ?? {},
      ['text'],
    );
    const submission = {};
    const generation = this.#generation;
    const epoch = this.#catalogEpoch;
    const projectRoot = this.#state.projectRoot;
    const permission = this.#state.permission;
    const inputModel = structuredClone(
      this.#state.modelCatalog?.models.find(
        (model) => model.model === turnSelection.model,
      ) ?? {},
    );
    const assertCurrent = () => {
      if (
        this.#turnSubmission !== submission ||
        this.#generation !== generation ||
        this.#catalogEpoch !== epoch ||
        this.#client !== client ||
        this.#state.threadId !== threadId ||
        this.#state.projectRoot !== projectRoot ||
        !this.#state.account ||
        this.#state.permission !== permission
      )
        throw new Error(
          'Codex 提交期间账号、项目、会话或权限已改变，请在当前会话重新提交。',
        );
    };
    this.#turnSubmission = submission;
    try {
      if (!projectRoot) throw new Error('请先打开游戏项目。');
      const prepared =
        retryInput ??
        (await prepareCopilotProjectInput(
          projectRoot,
          trimmed,
          attachments,
          inputModel,
        ));
      assertCopilotInputModalities(
        inputModel,
        prepared.input.some((item) => item.type === 'image')
          ? ['text', 'image']
          : ['text'],
      );
      assertCurrent();
      const modeInstruction =
        mode === 'ask'
          ? 'Ask mode: inspect and explain only. Do not modify files or run mutating tools.'
          : mode === 'plan'
            ? 'Plan mode: inspect the project and produce a concrete plan or ChangeSet proposal. Do not apply project changes.'
            : mode === 'goal'
              ? 'Goal mode: establish and pursue a durable project goal. Maintain a visible plan and use the ai-game-engine MCP tools and project skills. Route semantic game edits through validated ChangeSets. Inspect the returned approval status: an approved ChangeSet may be applied with change.apply under the current Codex permissions; do not request duplicate human approval. After proposing an authorized edit, inspect its diff and continue by calling change.apply with its exact proposalHash in the same task. Do not stop at the proposal or ask the user to transfer, resend, or manually apply it. Codex handles any required approval for that tool call. If the user requested only a preview, stop after previewing. Never grant or expand your own permissions or bypass preview/validation/audit/rollback. Use semantic MCP changes for game data; ordinary code and documentation may use native file tools under Codex permissions. If a structured plan tool is unavailable, include and keep updated a STUDIO_PLAN block in your response with one line per step formatted exactly as `- [completed|in_progress|pending] step` so Studio can display execution state.'
              : 'Agent mode: use the ai-game-engine MCP tools and project skills. Semantic game edits must be proposed as validated ChangeSets. Inspect the returned approval status: an approved ChangeSet may be applied with change.apply under the current Codex permissions; do not request duplicate human approval. After proposing an authorized edit, inspect its diff and continue by calling change.apply with its exact proposalHash in the same task. Do not stop at the proposal or ask the user to transfer, resend, or manually apply it. Codex handles any required approval for that tool call. If the user requested only a preview, stop after previewing. Never grant or expand your own permissions or bypass preview/validation/audit/rollback. Use semantic MCP changes for game data; ordinary code and documentation may use native file tools under Codex permissions.';
      if (mode === 'goal') {
        if (!this.#state.goal) {
          const response = await client.request<ThreadGoalSetResponse>(
            'thread/goal/set',
            {
              threadId,
              objective: trimmed,
              status: 'active',
              tokenBudget: goalTokenBudget ?? null,
            },
          );
          assertCurrent();
          this.#patch({ goal: response.goal, goalPlan: initialGoalPlan() });
        } else if (
          this.#state.goal.status !== 'active' &&
          this.#state.goal.status !== 'complete'
        ) {
          const response = await client.request<ThreadGoalSetResponse>(
            'thread/goal/set',
            { threadId, status: 'active' },
          );
          assertCurrent();
          this.#patch({ goal: response.goal });
        }
      }
      assertCurrent();
      this.#messageStream = new StudioAgentMessageStream();
      this.#requestedTurn = {
        mode,
        prompt: trimmed,
        selection: turnSelection,
        input: prepared,
      };
      let response;
      try {
        response = await client.startTurn(
          threadId,
          `${modeInstruction}\n\nDeveloper request:\n${trimmed}`,
          {
            input: [
              {
                type: 'text',
                text: `${modeInstruction}\n\nDeveloper request:\n${trimmed}`,
                text_elements: [],
              },
              ...prepared.input.slice(1),
            ],
            approvalPolicy: developmentExecutionPolicy(
              permission,
              mode,
              projectRoot,
            ).approvalPolicy,
            approvalsReviewer: developmentExecutionPolicy(
              permission,
              mode,
              projectRoot,
            ).approvalsReviewer,
            sandboxPolicy: developmentExecutionPolicy(
              permission,
              mode,
              projectRoot,
            ).sandboxPolicy,
            model: turnSelection.model,
            effort: turnSelection.effort,
          },
        );
      } finally {
        if (this.#turnSubmission === submission) this.#requestedTurn = null;
      }
      assertCurrent();
      this.#patch({ permissionPending: false });
      this.#persistThread(threadId);
      this.#turnInputSnapshot = {
        threadId,
        projectRoot,
        turnId: response.turn.id,
        value: prepared,
      };
      // turn/started and early deltas can precede the RPC response.
      if (this.#state.activeTurn?.id !== response.turn.id)
        this.#patch({
          activeTurn: {
            id: response.turn.id,
            mode,
            prompt: trimmed,
            requestSelection: turnSelection,
            status: 'inProgress',
            text: '',
            activities: ['turn/start'],
            feedback: {
              startedAt: Date.now(),
              updatedAt: Date.now(),
              items: [],
            },
            plan: mode === 'goal' ? this.#state.goalPlan : [],
            diff: '',
            usage: null,
            error: null,
          },
        });
      return this.getState();
    } finally {
      if (this.#turnSubmission === submission) this.#turnSubmission = null;
    }
  }

  setModel(model: string): CodexStudioState {
    this.#assertSelectionUnlocked();
    const selection = selectCopilotModel(
      this.#state.models,
      model,
      this.#state.reasoningEffort,
    );
    this.#saveThreadPreference(selection.model, selection.reasoningEffort);
    this.#patch({
      model: selection.model,
      reasoningEffort: selection.reasoningEffort,
      modelSelectionNotice: selection.adjusted
        ? selection.reasoningEffort
          ? `已按模型支持列表调整推理强度为 ${selection.reasoningEffort}。`
          : '该模型未提供可调推理强度，提交时不指定强度。'
        : null,
    });
    return this.getState();
  }

  setReasoningEffort(reasoningEffort: string): CodexStudioState {
    this.#assertSelectionUnlocked();
    assertCopilotEffort(this.#state.models, this.#state.model, reasoningEffort);
    this.#saveThreadPreference(this.#state.model!, reasoningEffort);
    this.#patch({ reasoningEffort, modelSelectionNotice: null });
    return this.getState();
  }

  #assertSelectionUnlocked(): void {
    const reason = copilotGoalSelectionLock(this.#state);
    if (reason) throw new Error(reason);
    if (this.#state.goal && this.#turnSubmission)
      throw new Error('Goal 轮次正在提交，请等待提交完成后再操作模型配置。');
  }

  #saveThreadPreference(model: string, effort: string): void {
    const configuration = this.#state.threadConfiguration;
    if (
      !this.#state.projectRoot ||
      !configuration ||
      configuration.threadId !== this.#state.threadId
    )
      return;
    writeCopilotThreadPreference(
      this.#state.projectRoot,
      configuration,
      model,
      effort || null,
    );
  }

  #restoreThreadPreference(
    configuration: ReturnType<typeof reconcileCopilotThreadConfiguration>,
  ) {
    try {
      const preference = readCopilotThreadPreference(
        this.#state.projectRoot!,
        configuration.threadConfiguration.threadId,
      );
      if (!preference) return configuration;
      if (
        !preferenceMatchesServer(preference, configuration.threadConfiguration)
      )
        return {
          ...configuration,
          modelSelectionNotice:
            '服务端会话配置已改变，采用服务端返回值，未用旧偏好覆盖。',
        };
      let notice: string | null = null;
      try {
        captureCopilotTurnSelection(
          this.#state.models,
          preference.model,
          preference.effort ?? '',
        );
      } catch {
        notice =
          '已恢复本会话的模型偏好，但当前目录无法验证，请重新选择后提交。';
      }
      return {
        ...configuration,
        model: preference.model,
        reasoningEffort: preference.effort ?? '',
        modelSelectionNotice: notice,
      };
    } catch (error) {
      return {
        ...configuration,
        modelSelectionNotice: `无法读取本地会话偏好，保留服务端配置。${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  setPermission(permission: DevelopmentPermission): CodexStudioState {
    this.#patch({ permission });
    return this.getState();
  }

  async setNativePermission(
    permission: NativePermissionMode,
  ): Promise<CodexStudioState> {
    if (!['on-request', 'auto-review', 'full-access'].includes(permission))
      throw new Error('无效的 Codex 权限模式。');
    if (
      this.#state.activeTurn?.status === 'inProgress' ||
      this.#state.goal?.status === 'active'
    )
      throw new Error('请先停止当前任务再切换权限。');
    this.#requireClient();
    if (!this.#state.threadId || !this.#state.projectRoot)
      throw new Error('请先打开 Codex 对话。');
    // The native protocol applies configuration on turn/start. Rejoining a loaded
    // thread with thread/resume intentionally ignores configuration overrides.
    this.#patch({ permission, permissionPending: true });
    return this.getState();
  }

  setDefaultReasoningEffort(effort: string): void {
    if (!effort || effort.length > 64)
      throw new Error('新会话默认推理强度无效。');
    this.#defaultReasoningEffort = effort;
  }

  #newConversationSettings(binding: string) {
    const initial = reconcileCopilotSelection(
      this.#state.models,
      null,
      this.#defaultReasoningEffort,
    );
    return {
      model: initial.model,
      approvalPolicy: developmentExecutionPolicy(
        this.#state.permission,
        'agent',
        this.#state.projectRoot,
      ).approvalPolicy,
      approvalsReviewer: developmentExecutionPolicy(
        this.#state.permission,
        'agent',
        this.#state.projectRoot,
      ).approvalsReviewer,
      sandbox: developmentExecutionPolicy(
        this.#state.permission,
        'agent',
        this.#state.projectRoot,
      ).sandbox,
      config: {
        ...this.#projectConfig(binding),
        ...(initial.model
          ? { model_reasoning_effort: initial.reasoningEffort || null }
          : {}),
      },
    };
  }

  setIntegrationPreferences(input: {
    mcpEnabled?: boolean;
    projectSkillsEnabled?: boolean;
  }): void {
    if (typeof input.mcpEnabled === 'boolean')
      this.#mcpEnabled = input.mcpEnabled;
    if (typeof input.projectSkillsEnabled === 'boolean')
      this.#projectSkillsEnabled = input.projectSkillsEnabled;
  }

  async applyIntegrationPreferences(input: {
    mcpEnabled?: boolean;
    projectSkillsEnabled?: boolean;
  }): Promise<CodexStudioState> {
    const mcpChanged =
      typeof input.mcpEnabled === 'boolean' &&
      input.mcpEnabled !== this.#mcpEnabled;
    this.setIntegrationPreferences(input);
    await this.#applyProjectSkillPreference();
    if (mcpChanged && this.#client && this.#state.account) {
      // Thread configuration is fixed at creation time. Preserve the old
      // conversation and create a new visible one with the effective MCP set.
      return this.createConversation();
    }
    return this.getState();
  }

  async retryTurn(): Promise<CodexStudioState> {
    const previous = this.#state.activeTurn;
    if (!previous || previous.status === 'inProgress')
      throw new Error('没有可以重试的已结束 Codex turn。');
    if (!previous.requestSelection)
      throw new Error(
        '原轮次没有可验证的模型配置，请明确选择模型并提交新请求。',
      );
    const snapshot = this.#turnInputSnapshot;
    if (
      !snapshot ||
      snapshot.threadId !== this.#state.threadId ||
      snapshot.projectRoot !== this.#state.projectRoot ||
      snapshot.turnId !== previous.id
    )
      throw new Error('原轮次输入快照不可用，请重新附加文件并提交新请求。');
    return this.#submitTurn(
      previous.mode,
      previous.prompt,
      previous.requestSelection,
      [],
      snapshot.value,
    );
  }

  async createConversation(): Promise<CodexStudioState> {
    const client = this.#requireClient();
    if (!this.#state.account) throw new Error('请先登录 Codex。');
    const root = this.#state.projectRoot!;
    const generation = this.#generation;
    const request = ++this.#conversationRequest;
    const binding = createMcpThreadBinding(root);
    const created = await client.startThread(
      this.#newConversationSettings(binding),
    );
    if (
      generation !== this.#generation ||
      client !== this.#client ||
      request !== this.#conversationRequest
    )
      return this.getState();
    this.#patch({
      permission: permissionFromCodex(created),
      permissionPending: false,
    });
    const configuration = reconcileCopilotThreadConfiguration(
      created,
      this.#state.models,
      'thread/start',
    );
    bindMcpThread(root, binding, created.thread.id);
    this.#historyThreadId = created.thread.id;
    this.#historyTurns = [];
    this.#historyCursor = null;
    this.#historyLoaded = false;
    this.#historyLoadingOlder = false;
    this.#patch({
      ...configuration,
      threadId: created.thread.id,
      status: 'ready',
      error: null,
      activeTurn: null,
      transcript: [],
      history: { hasMore: false, loading: false },
      goal: null,
      goalPlan: [],
    });
    // Empty native threads have no durable rollout yet. Keep the previous
    // recovery pointer until the first turn has actually been accepted.
    await this.#refreshConversations(this.#generation);
    return this.getState();
  }

  async selectConversation(threadId: string): Promise<CodexStudioState> {
    if (!this.#state.conversations.some((thread) => thread.id === threadId))
      throw new Error('该 Codex 对话不属于当前项目。');
    const client = this.#requireClient();
    const root = this.#state.projectRoot!;
    const generation = this.#generation;
    const request = ++this.#conversationRequest;
    const binding = createMcpThreadBinding(root);
    const resumed = await client.resumeThread(threadId, {
      config: this.#projectConfig(binding),
      excludeTurns: true,
    });
    if (
      generation !== this.#generation ||
      client !== this.#client ||
      request !== this.#conversationRequest
    )
      return this.getState();
    this.#patch({
      permission: permissionFromCodex(resumed),
      permissionPending: false,
    });
    const configuration = reconcileCopilotThreadConfiguration(
      resumed,
      this.#state.models,
      'thread/resume',
      threadId,
    );
    bindMcpThread(root, binding, threadId);
    this.#patch({
      ...this.#restoreThreadPreference(configuration),
      threadId,
      activeTurn: null,
      goalPlan: [],
    });
    this.#persistThread(threadId);
    await this.#hydrateConversation(threadId, this.#generation);
    return this.getState();
  }

  async loadOlderHistory(): Promise<CodexStudioState> {
    const threadId = this.#state.threadId;
    const cursor = this.#historyCursor;
    const generation = this.#generation;
    if (
      !threadId ||
      !cursor ||
      this.#historyLoadingOlder ||
      this.#state.history?.loading
    )
      return this.getState();
    this.#historyLoadingOlder = true;
    this.#patch({ history: { hasMore: true, loading: true } });
    try {
      const page = await this.#requireClient().request<ThreadTurnsListResponse>(
        'thread/turns/list',
        {
          threadId,
          cursor,
          limit: 20,
          sortDirection: 'desc',
          itemsView: 'summary',
        },
      );
      if (generation !== this.#generation || threadId !== this.#state.threadId)
        return this.getState();
      // An overlapping older page must not overwrite a newer turn refresh.
      this.#mergeHistory(page.data, true);
      this.#historyCursor = page.nextCursor;
      this.#historyLoadingOlder = false;
      this.#patch({
        transcript: this.#transcriptFromThread({ turns: this.#historyTurns }),
        history: { hasMore: !!page.nextCursor, loading: false },
        ...(this.#state.error?.startsWith('较早对话加载失败')
          ? { error: null }
          : {}),
      });
    } catch (error) {
      if (
        generation === this.#generation &&
        threadId === this.#state.threadId
      ) {
        this.#historyLoadingOlder = false;
        this.#patch({
          history: { hasMore: true, loading: false },
          error: `较早对话加载失败，可重试：${String(error)}`,
        });
      }
    }
    return this.getState();
  }

  async setGoal(
    objective: string,
    tokenBudget?: number | null,
  ): Promise<CodexStudioState> {
    const threadId = this.#state.threadId;
    if (!threadId) throw new Error('当前项目没有 Codex 对话。');
    const trimmed = objective.trim();
    if (!trimmed) throw new Error('Goal objective 不能为空。');
    this.#goalControlEpoch++;
    const response = await this.#requireClient().request<ThreadGoalSetResponse>(
      'thread/goal/set',
      {
        threadId,
        objective: trimmed,
        status: 'active',
        tokenBudget: tokenBudget ?? null,
      },
    );
    this.#patch({ goal: response.goal, goalPlan: initialGoalPlan() });
    return this.getState();
  }

  async setGoalStatus(status: ThreadGoalStatus): Promise<CodexStudioState> {
    const threadId = this.#state.threadId;
    if (!threadId || !this.#state.goal)
      throw new Error('当前对话没有可更新的 Goal。');
    if (status === 'active') {
      const goal = this.#state.goal;
      if (goal.status === 'active') return this.getState();
      if (goal.status === 'complete')
        throw new Error('已完成的 Goal 不能继续，请明确创建新目标。');
      return this.#resumeIdleGoal();
    }
    this.#goalControlEpoch++;
    const response = await this.#requireClient().request<ThreadGoalSetResponse>(
      'thread/goal/set',
      { threadId, status },
    );
    this.#patch({ goal: response.goal });
    return this.getState();
  }

  async #resumeIdleGoal(): Promise<CodexStudioState> {
    let client = this.#requireClient();
    const { threadId, projectRoot, permission } = this.#state;
    const goal = structuredClone(this.#state.goal);
    if (!goal || !threadId || !projectRoot || !this.#state.account)
      throw new Error('请先登录并恢复原 Goal 会话。');
    if (this.#turnSubmission || this.#state.activeTurn?.status === 'inProgress')
      throw new Error('当前已有 Codex turn 正在执行。');
    if (this.#state.pendingApprovals.length)
      throw new Error('请先处理待审批请求，再恢复 Goal。');
    const selection = captureCopilotTurnSelection(
      this.#state.models,
      this.#state.model,
      this.#state.reasoningEffort,
      this.#state.modelCatalog?.revision ?? 0,
    );
    const accountIdentity = JSON.stringify(this.#state.account);
    const goalEpoch = this.#goalControlEpoch;
    const mcpEnabled = this.#mcpEnabled;
    const skillsEnabled = this.#projectSkillsEnabled;
    const brokerConnection = this.#assetBrokerConnection;
    let generation = this.#generation;
    let catalogEpoch = this.#catalogEpoch;
    let conversationRequest = this.#conversationRequest;
    const submission = {};
    this.#turnSubmission = submission;
    const current = () => {
      if (
        this.#generation !== generation ||
        this.#catalogEpoch !== catalogEpoch ||
        this.#conversationRequest !== conversationRequest ||
        this.#mcpEnabled !== mcpEnabled ||
        this.#projectSkillsEnabled !== skillsEnabled ||
        this.#assetBrokerConnection !== brokerConnection ||
        this.#client !== client ||
        this.#turnSubmission !== submission ||
        this.#goalControlEpoch !== goalEpoch ||
        this.#state.threadId !== threadId ||
        this.#state.projectRoot !== projectRoot ||
        this.#state.permission !== permission ||
        JSON.stringify(this.#state.account) !== accountIdentity ||
        this.#state.goal?.createdAt !== goal.createdAt ||
        this.#state.goal?.objective !== goal.objective
      )
        throw new Error(
          '继续期间账号、项目、权限或 Goal 已改变，未恢复旧目标。',
        );
    };
    const assertLedger = (actual: ThreadGoal | null) => {
      if (
        !actual ||
        actual.threadId !== threadId ||
        actual.createdAt !== goal.createdAt ||
        actual.objective !== goal.objective ||
        actual.tokenBudget !== goal.tokenBudget ||
        actual.tokensUsed !== goal.tokensUsed ||
        actual.timeUsedSeconds !== goal.timeUsedSeconds ||
        actual.status !== goal.status
      )
        throw new Error('原 Goal 状态或累计用量已改变，未自动继续。');
    };
    try {
      // Closing an owned process is allowed only when all its loaded threads are idle.
      const loaded = await client.request<{
        data: string[];
        nextCursor: string | null;
      }>('thread/loaded/list', { limit: 100 });
      current();
      if (
        !Array.isArray(loaded.data) ||
        loaded.nextCursor ||
        loaded.data.length > 100
      )
        throw new Error('无法确认内核所有会话空闲，未重连。');
      for (const id of new Set([...loaded.data, threadId])) {
        const read = await client.request<{
          thread: { status: { type: string } };
        }>('thread/read', { threadId: id, includeTurns: false });
        current();
        const kernelStatus = read.thread?.status?.type;
        if (!['idle', 'notLoaded'].includes(kernelStatus))
          throw new Error(
            kernelStatus === 'active'
              ? `AI 内核会话 ${id} 仍报告 active，暂不能重连。请查看该会话的任务或待处理请求；这不代表游戏运行时正在执行。`
              : `无法确认 AI 内核会话 ${id} 已空闲（状态：${kernelStatus ?? 'unknown'}），暂不能重连。该状态不等于任务仍在执行。`,
          );
        if (id !== threadId) {
          const other = await client.request<ThreadGoalGetResponse>(
            'thread/goal/get',
            { threadId: id },
          );
          current();
          if (other.goal?.status === 'active')
            throw new Error('内核的其他 Goal 仍在自动推进，未重连。');
        }
      }
      const original = await client.request<ThreadGoalGetResponse>(
        'thread/goal/get',
        { threadId },
      );
      current();
      assertLedger(original.goal);
      const latest = this.getState();
      if (
        latest.pendingApprovals.length ||
        latest.activeTurn?.status === 'inProgress'
      )
        throw new Error('检查期间出现新任务或审批，未重连。');
      generation = ++this.#generation; // Invalidates old process exit/notification callbacks.
      this.#invalidateModelCatalog();
      catalogEpoch = this.#catalogEpoch;
      conversationRequest = this.#conversationRequest;
      this.#turnSubmission = submission;
      this.#patch({ status: 'recovering', error: null });
      await client.close();
      current();
      const launch = this.#options.resolveLaunch
        ? this.#options.resolveLaunch()
        : resolveBundledCodexSidecar({
            applicationRoot: this.#options.applicationRoot,
            runtimeExecutable: this.#options.runtimeExecutable,
          });
      client = new CodexAppServerClient({
        cwd: projectRoot,
        binary: launch.command,
        prefixArguments: launch.prefixArguments,
        env: launch.env,
      });
      this.#client = client;
      this.#bindClient(client, projectRoot, generation);
      await client.connect();
      current();
      const account = await client.request<GetAccountResponse>('account/read', {
        refreshToken: false,
      });
      current();
      if (JSON.stringify(account.account) !== accountIdentity) {
        this.#patch({ account: account.account });
        throw new Error('重连后的账号已改变，未恢复 Goal。');
      }
      await this.#applyProjectSkillPreference();
      current();
      await this.#refreshModels(generation);
      current();
      captureCopilotTurnSelection(
        this.#state.models,
        selection.model,
        selection.effort ?? '',
      );
      const binding = createMcpThreadBinding(projectRoot);
      const resumed = await client.resumeThread(threadId, {
        model: selection.model,
        approvalPolicy: developmentExecutionPolicy(
          permission,
          'goal',
          projectRoot,
        ).approvalPolicy,
        approvalsReviewer: developmentExecutionPolicy(
          permission,
          'goal',
          projectRoot,
        ).approvalsReviewer,
        sandbox: developmentExecutionPolicy(permission, 'goal', projectRoot)
          .sandbox,
        config: {
          ...this.#projectConfig(binding),
          model_reasoning_effort: selection.effort,
        },
        excludeTurns: true,
      });
      current();
      const configuration = reconcileCopilotThreadConfiguration(
        resumed,
        this.#state.models,
        'thread/resume',
        threadId,
      );
      if (
        resumed.model !== selection.model ||
        resumed.reasoningEffort !== selection.effort
      )
        throw new Error('Codex 未确认所选模型与推理强度，未恢复 Goal。');
      if (permissionFromCodex(resumed) !== permission)
        throw new Error('Codex 未确认所选原生权限，未恢复 Goal。');
      const restored = await client.request<ThreadGoalGetResponse>(
        'thread/goal/get',
        { threadId },
      );
      current();
      assertLedger(restored.goal);
      bindMcpThread(projectRoot, binding, threadId);
      this.#patch({
        ...configuration,
        permission: permissionFromCodex(resumed),
        permissionPending: false,
        status: 'ready',
        error: null,
      });
      current();
      const beforeActivation = this.#state.goal;
      const activated = await client.request<ThreadGoalSetResponse>(
        'thread/goal/set',
        { threadId, status: 'active' },
      );
      current();
      if (
        !activated.goal ||
        activated.goal.createdAt !== goal.createdAt ||
        activated.goal.objective !== goal.objective ||
        activated.goal.status !== 'active'
      )
        throw new Error('Codex 未确认原 Goal 恢复，请刷新状态。');
      // Do not overwrite a newer streamed ledger with an earlier RPC acknowledgement.
      if (this.#state.goal === beforeActivation)
        this.#patch({ goal: activated.goal });
      return this.getState();
    } catch (error) {
      if (
        this.#generation === generation &&
        this.#client === client &&
        this.#conversationRequest === conversationRequest &&
        this.#state.projectRoot === projectRoot &&
        this.#state.threadId === threadId &&
        this.#state.goal?.createdAt === goal.createdAt
      )
        this.#patch({
          status: 'error',
          error: `${error instanceof Error ? error.message : String(error)} 若内核连接不可用，请关闭并重新打开项目，再继续原 Goal。`,
        });
      throw error;
    } finally {
      if (this.#turnSubmission === submission) this.#turnSubmission = null;
    }
  }

  async stopGoal(): Promise<CodexStudioState> {
    this.#goalControlEpoch++;
    const threadId = this.#state.threadId;
    const goal = this.#state.goal;
    if (!threadId || !goal) throw new Error('当前对话没有可停止的 Goal。');
    const client = this.#requireClient();
    const generation = this.#generation;
    const turn = this.#state.activeTurn;
    const response = await stopCapturedCodexGoal({
      threadId,
      turnId: turn?.status === 'inProgress' ? turn.id : null,
      interrupt: (targetThread, targetTurn) =>
        client.interruptTurn(targetThread, targetTurn),
      assertConnection: () => {
        if (client !== this.#client || generation !== this.#generation)
          throw new Error(
            '停止过程中 Codex 连接已更换，未向新连接发送停止请求。',
          );
        if (
          this.#state.threadId === threadId &&
          this.#state.goal?.createdAt !== goal.createdAt
        )
          throw new Error('原 Goal 已被替换，未停止新 Goal。');
      },
      pause: (targetThread) =>
        client.request<ThreadGoalSetResponse>('thread/goal/set', {
          threadId: targetThread,
          status: 'paused',
        }),
    });
    if (
      client === this.#client &&
      generation === this.#generation &&
      this.#state.threadId === threadId &&
      this.#state.goal?.createdAt === goal.createdAt
    )
      this.#patch({ goal: response.goal });
    return this.getState();
  }

  async clearGoal(): Promise<CodexStudioState> {
    this.#goalControlEpoch++;
    const threadId = this.#state.threadId;
    if (!threadId || !this.#state.goal)
      throw new Error('当前对话没有可移除的 Goal。');
    if (this.#state.activeTurn?.status === 'inProgress') {
      await this.interruptTurn();
    }
    const response =
      await this.#requireClient().request<ThreadGoalClearResponse>(
        'thread/goal/clear',
        { threadId },
      );
    if (!response.cleared) throw new Error('Codex 未能移除当前 Goal。');
    this.#patch({ goal: null, goalPlan: [] });
    return this.getState();
  }

  async interruptTurn(): Promise<CodexStudioState> {
    const turn = this.#state.activeTurn;
    if (!turn || turn.status !== 'inProgress' || !this.#state.threadId) {
      throw new Error('当前没有可中断的 Codex turn。');
    }
    try {
      await this.#requireClient().interruptTurn(this.#state.threadId, turn.id);
      this.#patch({ activeTurn: { ...turn, status: 'interrupted' } });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('no active turn to interrupt')
      ) {
        this.#patch({
          activeTurn: {
            ...turn,
            status: 'completed',
            activities: [...turn.activities, 'turn/already-terminal'],
          },
        });
      } else {
        throw error;
      }
    }
    return this.getState();
  }

  decideApproval(
    id: string | number,
    decision: 'accept' | 'decline',
  ): CodexStudioState {
    const client = this.#requireClient();
    const approval = this.#state.pendingApprovals.find(
      (candidate) => candidate.id === id,
    );
    if (!approval) throw new Error('审批请求已失效或不存在。');
    if (decision === 'accept' && approval.canAccept === false)
      throw new Error('此请求需要完整表单或手动流程，不能用通用批准按钮代替。');
    if (approval.method === 'item/permissions/requestApproval') {
      const requested = approval.permissions;
      client.respond(id, {
        permissions:
          decision === 'accept' && requested
            ? {
                ...(requested.network ? { network: requested.network } : {}),
                ...(requested.fileSystem
                  ? { fileSystem: requested.fileSystem }
                  : {}),
              }
            : {},
        scope: 'turn',
      });
      this.#patch({
        pendingApprovals: this.#state.pendingApprovals.filter(
          (item) => item.id !== id,
        ),
      });
      return this.getState();
    }
    const modern =
      approval.method === 'item/commandExecution/requestApproval' ||
      approval.method === 'item/fileChange/requestApproval';
    const responseDecision = modern
      ? decision
      : decision === 'accept'
        ? 'approved'
        : 'denied';
    client.respond(
      id,
      approval.method === 'mcpServer/elicitation/request'
        ? {
            action: decision,
            content: decision === 'accept' ? {} : null,
            _meta: null,
          }
        : approval.method === 'item/commandExecution/requestApproval'
          ? { decision: responseDecision, acceptSettings: null }
          : { decision: responseDecision },
    );
    this.#patch({
      pendingApprovals: this.#state.pendingApprovals.filter(
        (candidate) => candidate.id !== id,
      ),
    });
    return this.getState();
  }

  async stop(): Promise<void> {
    this.#generation += 1;
    this.#invalidateModelCatalog();
    this.#stopping = true;
    this.#accountRefresh = null;
    const client = this.#client;
    this.#client = null;
    await client?.close();
    this.#state = initialState();
    this.#historyThreadId = null;
    this.#historyTurns = [];
    this.#historyCursor = null;
    this.#historyLoaded = false;
    this.#historyLoadingOlder = false;
    this.#emit();
  }

  async #startGeneration(
    projectRoot: string,
    generation: number,
  ): Promise<CodexStudioState> {
    this.#invalidateModelCatalog();
    const epoch = this.#catalogEpoch;
    try {
      const launch = this.#options.resolveLaunch
        ? this.#options.resolveLaunch()
        : resolveBundledCodexSidecar({
            applicationRoot: this.#options.applicationRoot,
            runtimeExecutable: this.#options.runtimeExecutable,
          });
      this.#state = {
        ...initialState(),
        status: this.#state.status === 'recovering' ? 'recovering' : 'starting',
        projectRoot,
        version: launch.version,
        model: this.#state.model,
        reasoningEffort: this.#state.reasoningEffort,
        permission: 'on-request',
      };
      this.#emit();
      const client = new CodexAppServerClient({
        cwd: projectRoot,
        binary: launch.command,
        prefixArguments: launch.prefixArguments,
        env: launch.env,
      });
      this.#client = client;
      this.#bindClient(client, projectRoot, generation);
      await client.connect();
      if (generation !== this.#generation) return this.getState();
      await this.#applyProjectSkillPreference();
      if (generation !== this.#generation) return this.getState();
      // App Server can announce the account during initialize or account/read.
      // Startup joins that refresh instead of returning early or creating a
      // second session. A logout invalidates the epoch without starting a refresh.
      if (epoch === this.#catalogEpoch) void this.#refreshAccount(generation);
      while (generation === this.#generation && client === this.#client) {
        const refresh = this.#accountRefresh;
        if (!refresh || refresh.generation !== generation || refresh.client !== client)
          break;
        await refresh.promise;
        if (this.#accountRefresh === refresh) break;
      }
    } catch (error) {
      if (generation === this.#generation && epoch === this.#catalogEpoch) {
        this.#patch({
          status: 'error',
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return this.getState();
  }

  #bindClient(
    client: CodexAppServerClient,
    projectRoot: string,
    generation: number,
  ): void {
    client.events.on(
      'notification',
      (message: { method?: string; params?: unknown }) => {
        if (generation !== this.#generation || !message.method) return;
        this.#patch({ lastEvent: message.method });
        if (message.method === 'serverRequest/resolved') {
          const resolved = message.params as { requestId?: string | number };
          this.#patch({
            pendingApprovals: this.#state.pendingApprovals.filter(
              (approval) => approval.id !== resolved.requestId,
            ),
          });
        }
        this.#updateTurnFromNotification(message.method, message.params);
        if (
          message.method === 'account/updated' ||
          message.method === 'account/login/completed'
        ) {
          void this.#refreshAccount(generation);
        }
        if (message.method === 'thread/goal/updated') {
          const params = message.params as
            | { threadId?: unknown; goal?: unknown }
            | undefined;
          if (
            params?.threadId === this.#state.threadId &&
            params.goal &&
            typeof params.goal === 'object'
          ) {
            this.#patch({ goal: params.goal as ThreadGoal });
          }
        }
        if (message.method === 'thread/goal/cleared') {
          const params = message.params as { threadId?: unknown } | undefined;
          if (params?.threadId === this.#state.threadId)
            this.#patch({ goal: null, goalPlan: [] });
        }
        if (message.method === 'turn/completed') {
          void this.#hydrateConversation(
            this.#state.threadId ?? '',
            generation,
          );
        }
      },
    );
    client.events.on('serverRequest', (request: ServerRequest) => {
      if (generation !== this.#generation) return;
      const params = request.params as {
        reason?: string | null;
        itemId?: string;
        callId?: string;
        command?: string;
        cwd?: string;
      };
      const elicitation =
        request.method === 'mcpServer/elicitation/request'
          ? (request.params as McpServerElicitationRequestParams)
          : undefined;
      const schema =
        elicitation && elicitation.mode !== 'url'
          ? (elicitation.requestedSchema as Record<string, unknown>)
          : null;
      const emptyForm = Boolean(
        schema &&
        schema.type === 'object' &&
        schema.properties &&
        typeof schema.properties === 'object' &&
        !Array.isArray(schema.properties) &&
        Object.keys(schema.properties).length === 0 &&
        (!schema.required ||
          (Array.isArray(schema.required) && schema.required.length === 0)),
      );
      const permissionRequest =
        request.method === 'item/permissions/requestApproval'
          ? request.params
          : null;
      const supported = [
        'item/commandExecution/requestApproval',
        'item/fileChange/requestApproval',
        'applyPatchApproval',
        'execCommandApproval',
        'item/permissions/requestApproval',
      ].includes(request.method);
      this.#patch({
        pendingApprovals: [
          ...this.#state.pendingApprovals,
          {
            id: request.id,
            method: request.method,
            reason: elicitation
              ? `${elicitation.serverName}: ${elicitation.message}${emptyForm ? '' : `\n需要完整表单或手动流程；当前通用按钮不能代填。\n请求结构：${JSON.stringify(schema)}`}`
              : [
                  params.reason,
                  params.command,
                  params.cwd,
                  permissionRequest
                    ? JSON.stringify(permissionRequest.permissions)
                    : null,
                ]
                  .filter(Boolean)
                  .join('\n') || null,
            itemId: params.itemId ?? params.callId ?? null,
            ...(elicitation
              ? { elicitation, canAccept: emptyForm }
              : { canAccept: supported }),
            ...(permissionRequest
              ? { permissions: permissionRequest.permissions }
              : {}),
          },
        ],
        lastEvent: request.method,
      });
    });
    client.events.on('exit', () => {
      if (
        generation !== this.#generation ||
        this.#stopping ||
        this.#restartAttempted
      )
        return;
      this.#restartAttempted = true;
      this.#patch({
        status: 'recovering',
        error: 'Codex App Server 意外退出，Studio 正在恢复项目会话。',
      });
      setTimeout(() => {
        if (generation === this.#generation && !this.#stopping) {
          void this.#startGeneration(projectRoot, generation);
        }
      }, 500);
    });
    client.events.on('protocolError', (error: unknown) => {
      if (generation === this.#generation) {
        this.#patch({ lastEvent: 'protocol/error', error: String(error) });
      }
    });
  }

  #refreshAccount(generation: number): Promise<void> {
    const client = this.#client;
    if (!client || generation !== this.#generation) return Promise.resolve();
    this.#invalidateModelCatalog();
    this.#patch({ account: null });
    const epoch = this.#catalogEpoch;
    const refresh = { generation, client, promise: Promise.resolve() };
    this.#accountRefresh = refresh;
    refresh.promise = (async () => {
      try {
        const account = await client.request<GetAccountResponse>('account/read', {
          refreshToken: false,
        });
        if (
          generation !== this.#generation ||
          epoch !== this.#catalogEpoch ||
          client !== this.#client
        )
          return;
        this.#patch({
          status: 'ready',
          account: account.account,
          requiresOpenaiAuth: account.requiresOpenaiAuth,
          error: null,
        });
        if (account.account) {
          await this.#refreshModels(generation);
          if (epoch !== this.#catalogEpoch) return;
          await this.#ensureProjectThread(generation);
        }
      } catch (error) {
        if (generation === this.#generation && epoch === this.#catalogEpoch) {
          this.#patch({
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          });
        }
      } finally {
        if (this.#accountRefresh === refresh) this.#accountRefresh = null;
      }
    })();
    return refresh.promise;
  }

  async #ensureProjectThread(generation: number): Promise<void> {
    if (
      !this.#client ||
      (this.#state.threadId &&
        this.#state.threadConfiguration?.threadId === this.#state.threadId) ||
      generation !== this.#generation
    )
      return;
    const client = this.#client;
    const epoch = this.#catalogEpoch;
    const request = this.#conversationRequest;
    const bindingRoot = this.#state.projectRoot!;
    const current = () =>
      generation === this.#generation &&
      epoch === this.#catalogEpoch &&
      client === this.#client &&
      request === this.#conversationRequest &&
      bindingRoot === this.#state.projectRoot &&
      !!this.#state.account;
    const sessionPath = join(
      this.#state.projectRoot ?? '',
      '.aigame',
      'local',
      'codex-session.json',
    );
    let storedThreadId: string | null = this.#state.threadId;
    if (!storedThreadId && existsSync(sessionPath)) {
      try {
        const stored = JSON.parse(readFileSync(sessionPath, 'utf8')) as {
          threadId?: unknown;
        };
        if (typeof stored.threadId === 'string')
          storedThreadId = stored.threadId;
      } catch {
        // A malformed local session is replaceable state, not project authority.
      }
    }
    let threadId: string;
    let configuration: ReturnType<typeof reconcileCopilotThreadConfiguration>;
    const binding = createMcpThreadBinding(bindingRoot);
    const projectConfig = this.#projectConfig(binding);
    if (storedThreadId) {
      try {
        const resumed = await client.resumeThread(storedThreadId, {
          config: projectConfig,
          excludeTurns: true,
        });
        if (!current()) return;
        this.#patch({
          permission: permissionFromCodex(resumed),
          permissionPending: false,
        });
        configuration = reconcileCopilotThreadConfiguration(
          resumed,
          this.#state.models,
          'thread/resume',
          storedThreadId,
        );
        threadId = resumed.thread.id;
      } catch (error) {
        if (!current()) return;
        throw new Error(
          `恢复原 Codex 会话失败，未新建或替换会话：${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
    } else {
      const created = await client.startThread(
        this.#newConversationSettings(binding),
      );
      if (!current()) return;
      this.#patch({
        permission: permissionFromCodex(created),
        permissionPending: false,
      });
      configuration = reconcileCopilotThreadConfiguration(
        created,
        this.#state.models,
        'thread/start',
      );
      threadId = created.thread.id;
    }
    if (!current()) return;
    bindMcpThread(bindingRoot, binding, threadId);
    if (current()) {
      if (storedThreadId) this.#persistThread(threadId);
      this.#patch({
        ...(storedThreadId
          ? this.#restoreThreadPreference(configuration)
          : configuration),
        threadId,
      });
      const mcp = await client.request<{
        data: Array<{
          name: string;
          runtimeStatus: string | null;
          tools: Record<string, unknown>;
        }>;
      }>('mcpServerStatus/list', { threadId, detail: 'full' });
      if (current()) {
        this.#patch({
          mcpServers: mcp.data.map((server) => ({
            name: server.name,
            status: server.runtimeStatus,
            toolCount: Object.keys(server.tools).length,
          })),
        });
      }
      if (!current()) return;
      await this.#refreshConversations(generation);
      // Newly created threads are not materialized until their first turn.
      // Resume history only for an existing thread; completion notifications
      // hydrate new threads once they actually have persisted turns.
      if (current() && storedThreadId)
        await this.#hydrateConversation(threadId, generation);
    }
  }

  #projectConfig(binding: string): { [key: string]: JsonValue | undefined } {
    return this.#mcpEnabled
      ? {
          ...nativePermissionConfig(this.#state.permission),
          mcp_servers: {
            'ai-game-engine': engineMcpLaunch(
              this.#options.applicationRoot,
              this.#options.runtimeExecutable ?? process.execPath,
              binding,
              this.#assetBrokerConnection,
            ),
          },
        }
      : nativePermissionConfig(this.#state.permission);
  }

  async #applyProjectSkillPreference(): Promise<void> {
    const client = this.#client;
    const projectRoot = this.#state.projectRoot;
    if (!client || !projectRoot) return;
    const skillRoot = join(projectRoot, '.agents', 'skills');
    await client.request('skills/extraRoots/set', {
      extraRoots:
        this.#projectSkillsEnabled && existsSync(skillRoot) ? [skillRoot] : [],
    });
    const response = await client.request<{
      data: Array<{ skills: Array<{ path: string; enabled: boolean }> }>;
    }>('skills/list', { cwds: [projectRoot], forceReload: true });
    for (const entry of response.data) {
      for (const skill of entry.skills) {
        if (!resolve(skill.path).startsWith(resolve(skillRoot))) continue;
        if (skill.enabled === this.#projectSkillsEnabled) continue;
        await client.request('skills/config/write', {
          path: skill.path,
          enabled: this.#projectSkillsEnabled,
        });
      }
    }
  }

  #persistThread(threadId: string): void {
    const sessionPath = join(
      this.#state.projectRoot ?? '',
      '.aigame',
      'local',
      'codex-session.json',
    );
    mkdirSync(dirname(sessionPath), { recursive: true });
    writeFileSync(
      sessionPath,
      `${JSON.stringify(
        {
          schemaVersion: '1.0.0',
          threadId,
          codexVersion: this.#state.version,
          updatedAt: new Date().toISOString(),
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
  }

  async #refreshConversations(generation: number): Promise<void> {
    const client = this.#client;
    const projectRoot = this.#state.projectRoot;
    if (!client || !projectRoot || generation !== this.#generation) return;
    const response = await client.request<ThreadListResponse>('thread/list', {
      cwd: projectRoot,
      limit: 50,
      sortKey: 'updated_at',
      sortDirection: 'desc',
      archived: false,
    });
    if (generation !== this.#generation) return;
    this.#patch({
      conversations: response.data.map((thread) => ({
        id: thread.id,
        title:
          thread.name?.trim() ||
          thread.preview.trim().split(/\r?\n/u)[0]?.slice(0, 60) ||
          '新对话',
        preview: thread.preview,
        updatedAt: thread.updatedAt,
        status:
          typeof thread.status === 'string'
            ? thread.status
            : JSON.stringify(thread.status),
      })),
    });
  }

  async #hydrateConversation(
    threadId: string,
    generation: number,
  ): Promise<void> {
    const client = this.#client;
    if (!client || !threadId || generation !== this.#generation) return;
    if (this.#historyThreadId !== threadId) {
      this.#historyThreadId = threadId;
      this.#historyTurns = [];
      this.#historyCursor = null;
      this.#historyLoaded = false;
      this.#historyLoadingOlder = false;
      this.#patch({
        transcript: [],
        history: { hasMore: false, loading: true },
      });
    }
    const refresh = ++this.#historyRefresh;
    try {
      const [page, goal] = await Promise.all([
        client.request<ThreadTurnsListResponse>('thread/turns/list', {
          threadId,
          limit: 20,
          sortDirection: 'desc',
          itemsView: 'summary',
        }),
        client.request<ThreadGoalGetResponse>('thread/goal/get', { threadId }),
      ]);
      if (
        generation !== this.#generation ||
        threadId !== this.#state.threadId ||
        refresh !== this.#historyRefresh
      )
        return;
      this.#mergeHistory(page.data);
      if (!this.#historyLoaded) this.#historyCursor = page.nextCursor;
      this.#historyLoaded = true;
      this.#patch({
        transcript: this.#transcriptFromThread({ turns: this.#historyTurns }),
        history: {
          hasMore: !!this.#historyCursor,
          loading: this.#historyLoadingOlder,
        },
        goal: goal.goal,
        goalPlan: goal.goal
          ? this.#planFromThread({ turns: this.#historyTurns }) ||
            (this.#state.goalPlan.length > 0
              ? this.#state.goalPlan
              : initialGoalPlan())
          : [],
      });
      await this.#refreshConversations(generation);
    } catch (error) {
      if (
        generation === this.#generation &&
        threadId === this.#state.threadId &&
        refresh === this.#historyRefresh
      ) {
        this.#patch({
          history: { hasMore: !!this.#historyCursor, loading: false },
          error: `Codex 对话恢复失败：${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
  }

  #mergeHistory(turns: Turn[], preserveExisting = false): void {
    const merged = new Map(this.#historyTurns.map((turn) => [turn.id, turn]));
    for (const turn of turns) {
      if (!preserveExisting || !merged.has(turn.id)) merged.set(turn.id, turn);
    }
    this.#historyTurns = [...merged.values()].sort(
      (a, b) =>
        (a.startedAt ?? 0) - (b.startedAt ?? 0) || a.id.localeCompare(b.id),
    );
  }

  #transcriptFromThread(thread: Pick<Thread, 'turns'>): CodexTranscriptEntry[] {
    return thread.turns.flatMap((turn) =>
      turn.items.flatMap((item): CodexTranscriptEntry[] => {
        if (item.type === 'userMessage') {
          const raw = item.content
            .flatMap((content) =>
              content.type === 'text' ? [content.text] : [],
            )
            .join('\n');
          const text = raw.includes('Developer request:')
            ? (raw.split('Developer request:').at(-1)?.trimStart() ?? '')
            : raw;
          return text
            ? [{ id: item.id, role: 'user', text, status: turn.status }]
            : [];
        }
        if (item.type === 'agentMessage')
          return [
            {
              id: item.id,
              role: 'assistant',
              text: item.text,
              status: turn.status,
            },
          ];
        if (item.type === 'plan')
          return [
            {
              id: item.id,
              role: 'plan',
              text: item.text,
              status: turn.status,
            },
          ];
        const activity = projectActivity(
          item as unknown as Record<string, unknown>,
          0,
        );
        if (activity)
          return [
            {
              id: item.id,
              role: 'activity',
              text: activity.label,
              status: activity.status,
              activity: {
                ...activity,
                status:
                  activity.status === 'inProgress' &&
                  turn.status !== 'inProgress'
                    ? 'ended'
                    : activity.status,
              },
            },
          ];
        return [];
      }),
    );
  }

  #planFromThread(thread: Pick<Thread, 'turns'>): CodexPlanStep[] | null {
    for (const turn of [...thread.turns].reverse()) {
      for (const item of [...turn.items].reverse()) {
        if (item.type !== 'agentMessage' && item.type !== 'plan') continue;
        const plan = deriveStudioPlanFromText(item.text);
        if (plan.length > 0) return plan;
      }
    }
    return null;
  }

  #requireClient(): CodexAppServerClient {
    if (!this.#client) throw new Error('当前项目没有运行 Codex App Server。');
    return this.#client;
  }

  #refreshModels(generation: number): Promise<void> {
    const client = this.#client;
    if (!client || generation !== this.#generation || !this.#state.account)
      return Promise.resolve();
    if (this.#catalogFlight) return this.#catalogFlight;
    const epoch = this.#catalogEpoch;
    const previous = this.#state.modelCatalog;
    const current = () =>
      generation === this.#generation &&
      epoch === this.#catalogEpoch &&
      client === this.#client;
    this.#patch({
      modelCatalog: {
        status: 'loading',
        epoch,
        revision: this.#catalogRevision,
        fetchedAt: previous?.fetchedAt ?? null,
        error: null,
        models: previous?.models ?? [],
        source: 'codex-app-server/model/list',
      },
    });
    const flight = (async () => {
      try {
        const response = await client.listAllModels();
        if (!current()) return;
        const visible = response.data.filter((model) => !model.hidden);
        const selection = reconcileCopilotSelection(
          visible,
          this.#state.model,
          this.#state.reasoningEffort,
        );
        this.#patch({
          ...selection,
          modelCatalog: {
            status: response.data.length ? 'fresh' : 'empty',
            epoch,
            revision: ++this.#catalogRevision,
            fetchedAt: Date.now(),
            error: null,
            models: response.data,
            source: 'codex-app-server/model/list',
          },
          models: visible.map(
            ({
              id,
              model,
              displayName,
              isDefault,
              supportedReasoningEfforts,
              defaultReasoningEffort,
            }) => ({
              id,
              model,
              displayName,
              isDefault,
              supportedReasoningEfforts,
              defaultReasoningEffort,
            }),
          ),
        });
      } catch (error) {
        if (current())
          this.#patch({
            modelCatalog: {
              status: previous?.fetchedAt ? 'stale' : 'error',
              epoch,
              revision: this.#catalogRevision,
              fetchedAt: previous?.fetchedAt ?? null,
              models: previous?.models ?? [],
              source: 'codex-app-server/model/list',
              error: error instanceof Error ? error.message : String(error),
            },
          });
      } finally {
        if (current()) this.#catalogFlight = null;
      }
    })();
    this.#catalogFlight = flight;
    return flight;
  }

  #updateTurnFromNotification(method: string, params: unknown): void {
    const value =
      params && typeof params === 'object'
        ? (params as Record<string, unknown>)
        : {};
    if (
      typeof value.threadId === 'string' &&
      value.threadId !== this.#state.threadId
    )
      return;
    if (method === 'turn/started') {
      const started = value.turn as { id?: string } | undefined;
      if (
        typeof started?.id !== 'string' ||
        started.id === this.#state.activeTurn?.id
      )
        return;
      const mode =
        this.#requestedTurn?.mode ?? (this.#state.goal ? 'goal' : 'agent');
      if (
        this.#requestedTurn &&
        this.#state.threadId &&
        this.#state.projectRoot
      )
        this.#turnInputSnapshot = {
          threadId: this.#state.threadId,
          projectRoot: this.#state.projectRoot,
          turnId: started.id,
          value: this.#requestedTurn.input,
        };
      this.#messageStream = new StudioAgentMessageStream();
      this.#patch({
        activeTurn: {
          id: started.id,
          mode,
          prompt:
            this.#requestedTurn?.prompt ?? this.#state.goal?.objective ?? '',
          requestSelection: this.#requestedTurn?.selection ?? null,
          status: 'inProgress',
          text: '',
          activities: ['turn/started'],
          feedback: { startedAt: Date.now(), updatedAt: Date.now(), items: [] },
          plan: mode === 'goal' ? this.#state.goalPlan : [],
          diff: '',
          usage: null,
          error: null,
        },
      });
      return;
    }
    let turn = this.#state.activeTurn;
    if (!turn) return;
    if (typeof value.turnId === 'string' && value.turnId !== turn.id) return;
    if (
      typeof value.threadId === 'string' &&
      value.threadId !== this.#state.threadId
    )
      return;
    const eventTurn = value.turn as { id?: string } | undefined;
    if (eventTurn?.id && eventTurn.id !== turn.id) return;
    if (
      turn.status === 'inProgress' &&
      (method.startsWith('item/') ||
        method.startsWith('turn/') ||
        method === 'error')
    ) {
      turn = {
        ...turn,
        feedback: reduceFeedback(turn.feedback, method, value, Date.now()),
      };
      this.#patch({ activeTurn: turn });
    }
    const completedItem = value.item as
      | { type?: string; id?: string; text?: string }
      | undefined;
    if (
      (method === 'item/agentMessage/delta' &&
        typeof value.delta === 'string' &&
        typeof value.itemId === 'string') ||
      (method === 'item/completed' &&
        completedItem?.type === 'agentMessage' &&
        typeof completedItem.id === 'string' &&
        typeof completedItem.text === 'string')
    ) {
      if (method === 'item/agentMessage/delta')
        this.#messageStream.append(
          value.itemId as string,
          value.delta as string,
        );
      else
        this.#messageStream.complete(completedItem!.id!, completedItem!.text!);
      const { text, plan: derivedPlan } = this.#messageStream.snapshot();
      this.#patch({
        activeTurn: {
          ...turn,
          text,
          plan: derivedPlan.length > 0 ? derivedPlan : turn.plan,
        },
        ...(turn.mode === 'goal' && derivedPlan.length > 0
          ? { goalPlan: derivedPlan }
          : {}),
      });
      return;
    }
    if (method === 'turn/completed') {
      const completed = value.turn as
        | { id?: string; status?: CodexTurnState['status']; error?: unknown }
        | undefined;
      if (completed?.id === turn.id) {
        this.#patch({
          activeTurn: {
            ...turn,
            status: completed.status ?? 'completed',
            error:
              completed.status === 'failed'
                ? JSON.stringify(completed.error ?? 'Codex turn failed')
                : null,
          },
        });
      }
      return;
    }
    if (method === 'turn/plan/updated') {
      const plan: CodexPlanStep[] = Array.isArray(value.plan)
        ? value.plan.flatMap((item) => {
            if (!item || typeof item !== 'object') return [];
            const entry = item as Record<string, unknown>;
            return typeof entry.step === 'string' &&
              typeof entry.status === 'string'
              ? [
                  {
                    step: entry.step,
                    status: normalizePlanStatus(entry.status, entry.step),
                  },
                ]
              : [];
          })
        : [];
      this.#patch({
        activeTurn: { ...turn, plan },
        ...(turn.mode === 'goal' ? { goalPlan: plan } : {}),
      });
      return;
    }
    if (method === 'turn/diff/updated' && typeof value.diff === 'string') {
      this.#patch({ activeTurn: { ...turn, diff: value.diff } });
      return;
    }
    if (method === 'thread/tokenUsage/updated') {
      const tokenUsage = value.tokenUsage as
        | {
            total?: Record<string, unknown>;
            modelContextWindow?: unknown;
          }
        | undefined;
      const total = tokenUsage?.total;
      if (total) {
        this.#patch({
          activeTurn: {
            ...turn,
            usage: {
              totalTokens: Number(total.totalTokens ?? 0),
              inputTokens: Number(total.inputTokens ?? 0),
              cachedInputTokens: Number(total.cachedInputTokens ?? 0),
              outputTokens: Number(total.outputTokens ?? 0),
              reasoningOutputTokens: Number(total.reasoningOutputTokens ?? 0),
              modelContextWindow:
                typeof tokenUsage?.modelContextWindow === 'number'
                  ? tokenUsage.modelContextWindow
                  : null,
            },
          },
        });
      }
      return;
    }
    if (
      method === 'item/started' ||
      method === 'item/completed' ||
      method === 'item/mcpToolCall/progress' ||
      method === 'error'
    ) {
      const item = value.item as
        | { type?: unknown; server?: unknown; tool?: unknown; status?: unknown }
        | undefined;
      const activity =
        item?.type === 'mcpToolCall'
          ? `${method}: ${String(item.server)}/${String(item.tool)} (${String(item.status)})`
          : method === 'item/mcpToolCall/progress' &&
              typeof value.message === 'string'
            ? `${method}: ${value.message}`
            : method;
      this.#patch({
        activeTurn: {
          ...turn,
          activities: [...turn.activities, activity].slice(-100),
          error:
            method === 'error'
              ? JSON.stringify(value.error ?? value)
              : turn.error,
        },
      });
    }
  }

  #patch(patch: Partial<CodexStudioState>): void {
    this.#state = { ...this.#state, ...patch };
    this.#emit();
  }

  #emit(): void {
    // The desktop coalescer needs only a notification, not a deep copy of the
    // entire conversation for every streamed token. Keep the snapshot event
    // for explicit consumers (including the live harness gates).
    this.events.emit('invalidated');
    if (this.events.listenerCount('state') > 0)
      this.events.emit('state', this.getState());
  }
}
