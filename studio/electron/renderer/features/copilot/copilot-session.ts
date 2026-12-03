import type { StudioDesktopApi } from '../../../contracts.ts';
import type { CodexStudioState, CodexTurnMode } from '../../../codex-process-manager.ts';

type Update<T> = T | ((current: T) => T);
type CodexPort = Pick<
  StudioDesktopApi['codex'],
  | 'getState'
  | 'onState'
  | 'startTurn'
  | 'login'
  | 'logout'
  | 'loadOlderHistory'
  | 'retryTurn'
  | 'createConversation'
  | 'selectConversation'
  | 'stopGoal'
  | 'clearGoal'
  | 'interruptTurn'
  | 'setGoalStatus'
  | 'decideApproval'
>;
export type CopilotSnapshot = Readonly<{
  codex: CodexStudioState | null;
  copilotPrompt: string;
  copilotMode: CodexTurnMode;
  copilotSendError: string | null;
  attachments: string[];
  attachmentBusy: boolean;
  sending: boolean;
  approvalReceipts: { threadId: string | null; text: string }[];
  goalStopError: { key: string; message: string } | null;
}>;

const rootKey = (root: string) => {
  const normalized = root.replaceAll('\\', '/').replace(/\/$/, '');
  return /^[a-z]:\//i.test(normalized) ? normalized.toLowerCase() : normalized;
};
function unwrap<T>(
  result: import('../../../../contracts/commands/result.ts').CommandResult<T>,
): T {
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
}

/** Project-scoped editor state. Authoritative conversations and approvals stay in the host. */
export class CopilotSession {
  readonly projectRoot: string;
  #port: CodexPort;
  #listeners = new Set<() => void>();
  #epoch = 0;
  #active = false;
  #events = 0;
  #unsubscribe: (() => void) | undefined;
  #snapshot: CopilotSnapshot = {
    codex: null,
    copilotPrompt: '',
    copilotMode: 'agent',
    copilotSendError: null,
    attachments: [],
    attachmentBusy: false,
    sending: false,
    approvalReceipts: [],
    goalStopError: null,
  };

  constructor(projectRoot: string, port: CodexPort) {
    this.projectRoot = projectRoot;
    this.#port = port;
  }
  getSnapshot = (): CopilotSnapshot => this.#snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  #patch(patch: Partial<CopilotSnapshot>): void {
    if (!this.#active) return;
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener();
  }
  #belongs(state: CodexStudioState): boolean {
    return (
      state.projectRoot !== null &&
      rootKey(state.projectRoot) === rootKey(this.projectRoot)
    );
  }
  #accept(state: CodexStudioState): void {
    if (!this.#belongs(state)) return;
    this.#patch({ codex: state });
  }
  connect(): () => void {
    this.#unsubscribe?.();
    this.#active = true;
    const epoch = ++this.#epoch;
    this.#patch({ sending: false });
    const events = this.#events;
    this.#unsubscribe = this.#port.onState((state) => {
      if (!this.#active || epoch !== this.#epoch) return;
      this.#events++;
      this.#accept(state);
    });
    void this.#port
      .getState()
      .then((result) => {
        if (!this.#active || epoch !== this.#epoch || events !== this.#events)
          return;
        this.#accept(unwrap(result));
      })
      .catch((error) => {
        if (this.#active && epoch === this.#epoch)
          this.#patch({ copilotSendError: String(error) });
      });
    return () => {
      if (epoch !== this.#epoch) return;
      this.#active = false;
      this.#epoch++;
      this.#unsubscribe?.();
      this.#unsubscribe = undefined;
    };
  }
  setPrompt = (value: Update<string>): void => {
    this.#patch({
      copilotPrompt:
        typeof value === 'function'
          ? value(this.#snapshot.copilotPrompt)
          : value,
    });
  };
  setMode = (value: Update<CodexTurnMode>): void => {
    this.#patch({
      copilotMode:
        typeof value === 'function' ? value(this.#snapshot.copilotMode) : value,
    });
  };
  setAttachments = (value: Update<string[]>): void => {
    this.#patch({
      attachments:
        typeof value === 'function' ? value(this.#snapshot.attachments) : value,
    });
  };
  setAttachmentBusy = (attachmentBusy: boolean): void => {
    this.#patch({ attachmentBusy });
  };
  setGoalError = (goalStopError: CopilotSnapshot['goalStopError']): void => {
    this.#patch({ goalStopError });
  };
  addApprovalReceipt(threadId: string | null, text: string): void {
    this.#patch({
      approvalReceipts: [
        ...this.#snapshot.approvalReceipts,
        { threadId, text },
      ],
    });
  }

  #binding(expectedThread: string | null) {
    const threadId = this.#snapshot.codex?.threadId;
    if (!this.#active || !threadId || threadId !== expectedThread)
      throw new Error('项目或对话已变化；旧操作未执行。');
    return { projectRoot: this.projectRoot, threadId };
  }
  async #invoke(
    operation: () => ReturnType<CodexPort['getState']>,
  ): ReturnType<CodexPort['getState']> {
    const epoch = this.#epoch,
      thread = this.#snapshot.codex?.threadId;
    try {
      if (!this.#active) throw new Error('项目会话已关闭。');
      const result = await operation();
      if (
        !result.ok &&
        this.#active &&
        epoch === this.#epoch &&
        thread === this.#snapshot.codex?.threadId
      )
        this.#patch({
          copilotSendError: `${result.error.code}: ${result.error.message}`,
        });
      return result;
    } catch (error) {
      const result = {
        ok: false as const,
        error: { code: 'COPILOT_ACTION_FAILED', message: String(error) },
      };
      if (
        this.#active &&
        epoch === this.#epoch &&
        thread === this.#snapshot.codex?.threadId
      )
        this.#patch({ copilotSendError: result.error.message });
      return result;
    }
  }
  login = () => this.#invoke(() => this.#port.login());
  logout = () => this.#invoke(() => this.#port.logout());
  actionsFor(threadId: string | null) {
    return {
      loadOlderHistory: () =>
        this.#invoke(() =>
          this.#port.loadOlderHistory(this.#binding(threadId)),
        ),
      retryTurn: () =>
        this.#invoke(() => this.#port.retryTurn(this.#binding(threadId))),
      createConversation: () =>
        this.#invoke(() =>
          this.#port.createConversation(this.#binding(threadId)),
        ),
      selectConversation: (targetThreadId: string) =>
        this.#invoke(() =>
          this.#port.selectConversation(
            targetThreadId,
            this.#binding(threadId),
          ),
        ),
      stopGoal: () =>
        this.#invoke(() => this.#port.stopGoal(this.#binding(threadId))),
      clearGoal: () =>
        this.#invoke(() => this.#port.clearGoal(this.#binding(threadId))),
      interruptTurn: () =>
        this.#invoke(() => this.#port.interruptTurn(this.#binding(threadId))),
      resumeGoal: () =>
        this.#invoke(() =>
          this.#port.setGoalStatus('active', this.#binding(threadId)),
        ),
      decideApproval: (id: string | number, decision: 'accept' | 'decline') =>
        this.#invoke(() =>
          this.#port.decideApproval(id, decision, this.#binding(threadId)),
        ),
    };
  }

  async send(
    prepareContext: () => Promise<string>,
    defaultGoalBudget: unknown,
  ): Promise<boolean> {
    const submitted = this.#snapshot;
    if (
      !this.#active ||
      submitted.sending ||
      submitted.attachmentBusy ||
      !submitted.copilotPrompt.trim()
    )
      return false;
    const epoch = this.#epoch;
    const thread = submitted.codex?.threadId;
    if (!thread) throw new Error('请等待当前项目对话就绪。');
    this.#patch({ sending: true, copilotSendError: null });
    try {
      const context = await prepareContext();
      if (!this.#active || epoch !== this.#epoch) return false;
      const state = unwrap(await this.#port.getState());
      if (!this.#active || epoch !== this.#epoch) return false;
      if (
        !this.#active ||
        epoch !== this.#epoch ||
        !this.#belongs(state) ||
        state.threadId !== thread ||
        this.#snapshot.codex?.threadId !== thread
      )
        throw new Error('项目或对话已变化；未发送旧请求，请重新确认上下文。');
      const candidate = Number(defaultGoalBudget ?? 0);
      const budget =
        submitted.copilotMode === 'goal' &&
        !state.goal &&
        Number.isSafeInteger(candidate) &&
        candidate > 0
          ? candidate
          : null;
      unwrap(
        await this.#port.startTurn(
          submitted.copilotMode,
          submitted.copilotPrompt + context,
          submitted.attachments.map((path) => ({
            path,
            kind: /\.(png|jpe?g|webp|gif)$/i.test(path) ? 'image' : 'reference',
          })),
          budget,
          { projectRoot: this.projectRoot, threadId: thread },
        ),
      );
      if (
        this.#active &&
        epoch === this.#epoch &&
        this.#snapshot.codex?.threadId === thread &&
        this.#snapshot.copilotPrompt === submitted.copilotPrompt
      )
        this.setPrompt('');
      return true;
    } catch (error) {
      if (!this.#active || epoch !== this.#epoch) return false;
      if (this.#active && epoch === this.#epoch)
        this.#patch({ copilotSendError: String(error) });
      throw error;
    } finally {
      if (this.#active && epoch === this.#epoch)
        this.#patch({ sending: false });
    }
  }
}
