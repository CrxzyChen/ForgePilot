import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { CodexProcessManager, type CodexStudioState } from '../studio/electron/codex-process-manager.ts';
import { CodexAppServerClient } from '../studio/server/codex-app-server-client.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { parseModelRecipe } from '../studio/model/model-recipe.ts';

if (!process.argv.includes('--live'))
  throw new Error(
    'Use --live explicitly; this gate uses the authenticated Studio Codex account.',
  );
const repository = resolve('.');
const modelProposal = process.argv.includes('--model-proposal');
const engineDiscovery =
  process.argv.includes('--engine-discovery') || modelProposal;
const scratch = mkdtempSync(join(repository, 'artifacts', 'p38-live-astra-'));
let projectRoot = scratch;
if (engineDiscovery) {
  mkdirSync(join(scratch, 'projects'));
  projectRoot = new ProjectManager({
    templateRoot: join(repository, 'templates'),
    storageDirectory: join(scratch, 'settings'),
    engineVersion: '0.4.0-preview.1',
  }).createProject({
    parentDirectory: join(scratch, 'projects'),
    directoryName: 'discovery',
    name: 'Live Copilot discovery',
    preset: 'empty-3d',
    initializeGit: false,
  }).root;
}
const evidencePath = join(scratch, 'live-model-evidence.json');
function authorityHashes(
  directory = projectRoot,
  prefix = '',
): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory, { withFileTypes: true })
      .filter((entry) => !['.aigame', '.git'].includes(entry.name))
      .flatMap((entry): Array<[string, string]> => {
        const path = prefix + entry.name;
        if (entry.isDirectory())
          return Object.entries(
            authorityHashes(join(directory, entry.name), path + '/'),
          );
        assert(entry.isFile(), 'Unexpected non-regular project entry');
        return [
          [
            path,
            createHash('sha256')
              .update(readFileSync(join(directory, entry.name)))
              .digest('hex'),
          ],
        ];
      })
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}
const initialAuthority = engineDiscovery ? authorityHashes() : null;
const targetModel = 'gpt-6-astra';
const targetEffort = 'medium';
const manager = new CodexProcessManager({
  applicationRoot: repository,
  runtimeExecutable: process.execPath,
});
manager.setIntegrationPreferences({
  mcpEnabled: engineDiscovery,
  projectSkillsEnabled: engineDiscovery,
});
manager.setPermission('read-only');
const evidence: Record<string, unknown> = {
  gate: 'P38 live Studio Codex manager model smoke',
  result: 'running',
  liveAccount: true,
  electronUi: 'NOT_RUN',
  gameAuthorship: false,
  studioEngineMcp: engineDiscovery,
  modelProposal,
  projectSkillsEnabled: engineDiscovery,
  targetModel,
  targetEffort,
  startedAt: new Date().toISOString(),
  ...(engineDiscovery ? { initialAuthorityHashes: initialAuthority } : {}),
  sourceHashes: Object.fromEntries(
    [
      'studio/electron/codex-process-manager.ts',
      'studio/server/codex-app-server-client.ts',
      'studio/electron/copilot-thread-configuration.ts',
      'scripts/check-p38-live-copilot-models.ts',
      ...(engineDiscovery ? ['dist/electron/engine-mcp/server.js'] : []),
    ].map((path) => [
      path,
      createHash('sha256')
        .update(readFileSync(join(repository, path)))
        .digest('hex'),
    ]),
  ),
};
const save = () =>
  writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
const observedTools: Array<Record<string, unknown>> = [];
// oxlint-disable-next-line typescript/unbound-method -- Explicit .call(this) preserves production transport ownership.
const originalConnect = CodexAppServerClient.prototype.connect;
CodexAppServerClient.prototype.connect = function () {
  this.events.on(
    'notification',
    (event: {
      method: string;
      params?: {
        threadId?: string;
        turnId?: string;
        item?: Record<string, unknown>;
      };
    }) => {
      if (!engineDiscovery || event.method !== 'item/completed') return;
      const item = event.params?.item;
      if (item?.type !== 'mcpToolCall') return;
      // Do not retain raw tool output, arguments, credentials or account identity.
      observedTools.push({
        id: item.id,
        server: item.server,
        tool: item.tool,
        status: item.status,
        threadId: event.params?.threadId,
        turnId: event.params?.turnId,
        hasError: !!item.error,
        hasResult: !!item.result,
      });
      evidence.toolCalls = observedTools;
      save();
      console.log(
        JSON.stringify({
          stage: 'tool-completed',
          server: item.server,
          tool: item.tool,
          status: item.status,
        }),
      );
    },
  );
  return originalConnect.call(this);
};
// oxlint-disable-next-line typescript/unbound-method -- Explicitly rebound with .call(this, ...) below; this wrapper records but does not replace the live transport.
const originalStart = CodexAppServerClient.prototype.startTurn;
CodexAppServerClient.prototype.startTurn = function (
  threadId,
  prompt,
  overrides,
) {
  evidence.actualRequest = {
    threadId,
    model: overrides?.model,
    effort: overrides?.effort,
    approvalPolicy: overrides?.approvalPolicy,
    sandboxType: overrides?.sandboxPolicy?.type,
  };
  save();
  return originalStart.call(this, threadId, prompt, overrides);
};
let cleanup = () => {};
try {
  save();
  console.log(
    JSON.stringify({ stage: 'connecting', projectRoot, evidencePath }),
  );
  const ready = await manager.start(projectRoot);
  assert.equal(ready.status, 'ready', ready.error ?? 'Codex startup failed');
  assert(ready.account, 'No authenticated Studio Codex account');
  assert(ready.threadId, 'No confirmed thread');
  assert.equal(ready.threadConfiguration?.modelProvider, 'openai');
  evidence.sidecarVersion = ready.version;
  evidence.accountType = ready.account.type;
  if (engineDiscovery) {
    evidence.mcpServers = ready.mcpServers;
    assert(
      ready.mcpServers.some(
        (server) => server.name === 'ai-game-engine' && server.toolCount > 0,
      ),
      'Engine MCP tools unavailable',
    );
  }
  evidence.catalog = {
    status: ready.modelCatalog?.status,
    fetchedAt: ready.modelCatalog?.fetchedAt,
    revision: ready.modelCatalog?.revision,
    count: ready.modelCatalog?.models.length,
    source: ready.modelCatalog?.source,
  };
  const target = ready.modelCatalog?.models.find(
    (item) => item.model === targetModel,
  );
  evidence.availableModels = ready.modelCatalog?.models.map((item) => ({
    model: item.model,
    hidden: item.hidden,
    efforts: item.supportedReasoningEfforts.map(
      (effort) => effort.reasoningEffort,
    ),
  }));
  evidence.targetCheck = {
    found: !!target,
    mediumSupported:
      target?.supportedReasoningEfforts.some(
        (item) => item.reasoningEffort === targetEffort,
      ) ?? false,
  };
  save();
  assert(target, 'Requested Astra model is absent; no fallback is allowed');
  assert(
    target.supportedReasoningEfforts.some(
      (item) => item.reasoningEffort === targetEffort,
    ),
    'Astra medium is absent; no fallback is allowed',
  );
  manager.setModel(targetModel);
  manager.setReasoningEffort(targetEffort);
  const terminal = new Promise<CodexStudioState>((resolveState, reject) => {
    const timer = setTimeout(
      () => {
        cleanup();
        reject(new Error('Live turn timed out'));
      },
      modelProposal ? 600_000 : 180_000,
    );
    const onState = (state: CodexStudioState) => {
      if (state.activeTurn && state.activeTurn.status !== 'inProgress') {
        cleanup();
        resolveState(state);
      }
    };
    cleanup = () => {
      clearTimeout(timer);
      manager.events.off('state', onState);
    };
    manager.events.on('state', onState);
  });
  // Attach rejection handling before an asynchronous start failure can leave a timer promise unobserved.
  void terminal.catch(() => {});
  console.log(
    JSON.stringify({
      stage: 'turn-start',
      model: targetModel,
      effort: targetEffort,
    }),
  );
  await manager.startTurn(
    modelProposal ? 'plan' : 'ask',
    modelProposal
      ? '请根据这个空白 3D 项目的 AGENTS、建模 Skills 和实时引擎能力，为低多边形经营游戏设计一个小型候车亭：有两张独立座椅、可遮雨的顶棚、背板与侧面的站牌，正面通道保持开放；采用温暖木色与深色金属，尺寸符合米制成人尺度。你自己决定造型、配方和稳定语义 ID，不使用外部素材服务。先查询项目和模型命令契约，制作模型创建的实际预览并通过引擎工具提交 ChangeSet 提案，然后暂停等待审批。不要直接写文件、执行 shell、批准或应用提案，也不要修改已有游戏文件。最后说明你的造型选择与提案 ID。'
      : engineDiscovery
        ? 'Read-only engine discovery verification. Use this project’s ai-game-engine MCP server yourself to call model.describe and project.get_info. Read the discovered authoring contract and report the three model authoring command names and the required approval path. Do not modify any files, propose or apply changes, call asset providers, use a shell, or answer from memory. If the tools are unavailable, report that fact.'
        : 'This is a model connectivity check. Do not call tools or read/write files. Reply only with OK.',
  );
  const finished = await terminal;
  evidence.turnId = finished.activeTurn?.id;
  evidence.turnStatus = finished.activeTurn?.status;
  evidence.requestSelection = finished.activeTurn?.requestSelection;
  evidence.replyCharacters = finished.activeTurn?.text.length;
  evidence.effectiveTurnConfiguration = 'NOT_RETURNED_BY_TURN_START';
  assert.equal(
    finished.activeTurn?.status,
    'completed',
    'Live turn did not complete',
  );
  assert(finished.activeTurn.text.trim().length > 0, 'Empty live response');
  assert.equal(finished.activeTurn.requestSelection?.model, targetModel);
  assert.equal(finished.activeTurn.requestSelection?.effort, targetEffort);
  if (engineDiscovery) {
    for (const tool of [
      'model.describe',
      'project.get_info',
      ...(modelProposal ? ['model.preview', 'change.propose'] : []),
    ]) {
      assert(
        observedTools.some(
          (item) =>
            item.server === 'ai-game-engine' &&
            item.tool === tool &&
            item.status === 'completed' &&
            !item.hasError &&
            item.hasResult &&
            item.turnId === finished.activeTurn?.id &&
            item.threadId === finished.threadId,
        ),
        `Missing successful AI invocation: ${tool}`,
      );
    }
    const finalAuthority = authorityHashes();
    evidence.changedAuthorityPaths = [
      ...new Set([
        ...Object.keys(initialAuthority!),
        ...Object.keys(finalAuthority),
      ]),
    ].filter((path) => initialAuthority![path] !== finalAuthority[path]);
    save();
    assert.deepEqual(
      finalAuthority,
      initialAuthority,
      'Read-only discovery changed project authority',
    );
    evidence.projectAuthorityUnchanged = true;
  }
  if (modelProposal) {
    const registry = new StudioCommandRegistry({
      projectRoot,
      kernelCliPath: join(repository, 'target/debug/kernelctl.exe'),
    });
    try {
      const changes = new StudioChangeSetService({
        projectRoot,
        kernelCliPath: join(repository, 'target/debug/kernelctl.exe'),
        registry,
      }).list();
      const candidates = changes.filter(
        (change) =>
          change.status === 'awaitingApproval' &&
          change.operations.some(
            (operation) => operation.command === 'model.create',
          ),
      );
      assert.equal(
        candidates.length,
        1,
        'Expected one unapplied model proposal',
      );
      const proposal = candidates[0];
      assert.equal(proposal.approval, null, 'Test does not grant approval');
      assert(
        proposal.operations.every(
          (operation) => operation.command === 'model.create',
        ),
      );
      const recipes = proposal.operations.map((operation) =>
        parseModelRecipe(JSON.stringify(operation.input.recipe)),
      );
      evidence.proposal = {
        id: proposal.id,
        proposalHash: proposal.proposalHash,
        status: proposal.status,
        files: proposal.files.map((file) => ({
          path: file.path,
          beforeHash: file.beforeHash,
          afterHash: file.afterHash,
        })),
        models: recipes.map((recipe) => ({
          modelId: recipe.modelId,
          partCount: recipe.parts.length,
          materialCount: recipe.materials.length,
        })),
        authoredBy: 'Studio Copilot',
        approved: false,
        applied: false,
        visuallyAccepted: false,
      };
    } finally {
      registry.dispose();
    }
  }
  evidence.result = 'passed';
} catch (error) {
  evidence.result = 'failed';
  // No account identity, auth material, raw server error or response text is exported.
  evidence.failureType = error instanceof Error ? error.name : 'UnknownError';
  process.exitCode = 1;
} finally {
  cleanup();
  await manager.stop();
  CodexAppServerClient.prototype.startTurn = originalStart;
  CodexAppServerClient.prototype.connect = originalConnect;
  evidence.finishedAt = new Date().toISOString();
  save();
  console.log(
    JSON.stringify({
      result: evidence.result,
      evidencePath,
      catalog: evidence.catalog,
      turnStatus: evidence.turnStatus,
    }),
  );
}
