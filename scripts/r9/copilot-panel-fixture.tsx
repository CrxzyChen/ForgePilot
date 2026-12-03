import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CopilotPanel, useCopilotSession } from '../../studio/electron/renderer/features/copilot/index.ts';
import type { CodexStudioState, CodexTurnState } from '../../studio/electron/codex-process-manager.ts';
import type { StudioDesktopApi } from '../../studio/electron/contracts.ts';
import '../../studio/electron/renderer/styles.css';

const projectRoot = 'C:/r9/copilot-fixture';
const state: CodexStudioState = {
  status: 'ready',
  projectRoot,
  version: 'fixture',
  account: {
    type: 'chatgpt',
    email: 'fixture@example.invalid',
    planType: 'plus',
  },
  requiresOpenaiAuth: false,
  threadId: 'thread-one',
  model: 'fixture-a',
  models: ['fixture-a', 'fixture-b'].map((id) => ({
    id,
    model: id,
    displayName: id,
    isDefault: id === 'fixture-a',
    supportedReasoningEfforts: [
      { reasoningEffort: 'medium', description: 'Medium' },
      { reasoningEffort: 'high', description: 'High' },
    ],
    defaultReasoningEffort: 'medium',
  })),
  reasoningEffort: 'medium',
  permission: 'on-request',
  conversations: ['thread-one', 'thread-two'].map((id) => ({
    id,
    title: id,
    preview: '',
    updatedAt: 1,
    status: 'idle',
  })),
  transcript: [],
  history: { hasMore: true, loading: false },
  goal: null,
  goalPlan: [],
  completionRun: null,
  mcpServers: [],
  pendingApprovals: [],
  lastEvent: null,
  activeTurn: null,
  error: null,
};
const listeners = new Set<(state: CodexStudioState) => void>();
const calls: { name: string; args: unknown[] }[] = [];
const publish = () => {
  for (const listener of listeners) listener(structuredClone(state));
};
const ok = () => ({ ok: true as const, value: structuredClone(state) });
const record = (name: string, args: unknown[]) => {
  calls.push({ name, args });
};
let releaseSend: (() => void) | undefined;
let failSend = false;
const active = (status: CodexTurnState['status']): CodexTurnState => ({
  id: 'turn-fixture',
  mode: 'agent',
  prompt: 'Fixture request',
  status,
  text: '',
  activities: [],
  plan: [],
  diff: '',
  usage: null,
  error: null,
});
const api: StudioDesktopApi['codex'] = {
  getState: async () => ok(),
  onState: (listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  startTurn: async (...args) => {
    record('startTurn', args);
    if (failSend)
      return {
        ok: false,
        error: {
          code: 'FIXTURE_FAILURE',
          message: 'local fixture send failure',
        },
      };
    state.activeTurn = active('inProgress');
    publish();
    await new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    return ok();
  },
  interruptTurn: async (...args) => {
    record('interruptTurn', args);
    state.activeTurn = active('interrupted');
    publish();
    return ok();
  },
  retryTurn: async (...args) => {
    record('retryTurn', args);
    state.activeTurn = active('inProgress');
    publish();
    return ok();
  },
  stopGoal: async (...args) => {
    record('stopGoal', args);
    if (state.goal) state.goal.status = 'paused';
    publish();
    return ok();
  },
  setGoalStatus: async (...args) => {
    record('setGoalStatus', args);
    if (state.goal) state.goal.status = args[0];
    publish();
    return ok();
  },
  clearGoal: async (...args) => {
    record('clearGoal', args);
    state.goal = null;
    publish();
    return ok();
  },
  decideApproval: async (...args) => {
    record('decideApproval', args);
    state.pendingApprovals = state.pendingApprovals.filter(
      (item) => item.id !== args[0],
    );
    publish();
    return ok();
  },
  selectConversation: async (...args) => {
    record('selectConversation', args);
    state.threadId = args[0];
    state.activeTurn = null;
    state.transcript = [];
    publish();
    return ok();
  },
  createConversation: async (...args) => {
    record('createConversation', args);
    state.threadId = 'thread-three';
    state.activeTurn = null;
    publish();
    return ok();
  },
  loadOlderHistory: async (...args) => {
    record('loadOlderHistory', args);
    state.transcript = [
      {
        id: 'older',
        role: 'assistant',
        text: 'older fixture history',
        status: 'completed',
      },
    ];
    state.history = { hasMore: false, loading: false };
    publish();
    return ok();
  },
  setModel: async (...args) => {
    record('setModel', args);
    state.model = args[0];
    publish();
    return ok();
  },
  setReasoningEffort: async (...args) => {
    record('setReasoningEffort', args);
    state.reasoningEffort = args[0];
    publish();
    return ok();
  },
  setPermission: async (...args) => {
    record('setPermission', args);
    state.permission = args[0];
    publish();
    return ok();
  },
  refreshModels: async () => ok(),
  login: async () => {
    throw new Error('Real login must not run in fixture');
  },
  logout: async () => {
    state.account = null;
    publish();
    return ok();
  },
  importAttachment: async () => {
    throw new Error('Attachment import covered by its dedicated UI fixture');
  },
  setDevelopmentPolicy: async () => {
    throw new Error('No policy side effects in fixture');
  },
  authorizeGoalChanges: async () => {
    throw new Error('No independent Goal authority');
  },
  setGoal: async () => {
    throw new Error('Unused legacy setGoal API');
  },
};
window.aiGameStudio = { codex: api } as StudioDesktopApi;
let setMounted: (mounted: boolean) => void;
let setProjectRoot: (root: string) => void;
let oldListeners: Array<(state: CodexStudioState) => void> = [];
let oldState: CodexStudioState | undefined;
const control = {
  calls,
  switchProject: (root: string) => {
    oldListeners = [...listeners];
    oldState = structuredClone(state);
    state.projectRoot = root;
    state.threadId = `thread:${root}`;
    state.activeTurn = null;
    state.goal = null;
    state.pendingApprovals = [];
    failSend = false;
    setProjectRoot(root);
  },
  lateOldState: () => {
    if (!oldState) return;
    for (const listener of [...oldListeners, ...listeners])
      listener(structuredClone(oldState));
  },
  releaseSend: () => releaseSend?.(),
  listeners: () => listeners.size,
  failSend: () => {
    failSend = true;
  },
  goal: () => {
    state.activeTurn = null;
    state.goal = {
      threadId: state.threadId!,
      objective: 'Local fixture goal',
      status: 'active',
      tokenBudget: null,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    publish();
  },
  approvals: () => {
    state.pendingApprovals = [
      {
        id: 'allow',
        method: 'item/commandExecution/requestApproval',
        reason: 'fixture approval',
        itemId: null,
        canAccept: true,
      },
      {
        id: 'deny',
        method: 'item/commandExecution/requestApproval',
        reason: 'manual form required',
        itemId: null,
        canAccept: false,
      },
    ];
    publish();
  },
  unmount: () => setMounted(false),
};
declare global {
  interface Window {
    r9CopilotFixture: typeof control;
  }
}
window.r9CopilotFixture = control;
function Panel({ root }: { root: string }) {
  const { session } = useCopilotSession(root);
  return (
    <CopilotPanel
      session={session}
      agentPreferences={{ planVisible: true }}
      onLogin={() => {
        throw new Error('No real login');
      }}
      onOpenPermissions={() => record('openPermissions', [])}
      onSend={() =>
        void session.send(async () => '\nfixture context', null).catch(() => {})
      }
    />
  );
}
function Fixture() {
  const [mounted, update] = useState(true);
  const [root, updateRoot] = useState(projectRoot);
  useEffect(() => {
    setMounted = update;
    setProjectRoot = updateRoot;
  }, [update]);
  return (
    <main style={{ height: '100vh', width: 420, marginLeft: 'auto' }}>
      {mounted && <Panel key={root} root={root} />}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
