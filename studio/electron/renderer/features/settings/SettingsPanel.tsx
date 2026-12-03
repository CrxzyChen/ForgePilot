import { useSyncExternalStore } from 'react';
import { Settings, ShieldCheck, RotateCcw } from 'lucide-react';
import { WaterRayTracingSetting } from './WaterRayTracingSetting.tsx';
import { StorageCleanupSetting } from './StorageCleanupSetting.tsx';
import { SettingsSession } from './settings-session.ts';
import {
  generationTools,
  providerCatalogModels,
  providerDisplayName,
  providerCatalogTime,
  type GenerationToolId,
  type GenerationToolDefinition,
} from './generation-tools.ts';
import { CredentialDeleteButton } from '../../CredentialDeleteButton.tsx';
import { ModelKnowledgeUpgradePanel } from '../../ModelKnowledgeUpgradePanel.tsx';
import { ExternalArtSettings } from '../external-art/ExternalArtSettings.tsx';
import { DevelopmentPermissionControls } from '../../DevelopmentPermissionControls.tsx';
import { generationToolAdapterReady } from '../../generation-tool-readiness.ts';
import type { AssetProviderHealth } from '../../../../contracts/commands/asset-jobs.ts';
import type { StudioChangeSet } from '../../../../contracts/commands/changesets.ts';
import type { CodexStudioState } from '../../../codex-process-manager.ts';
import type {
  ProviderModelCatalog,
  ProviderModelDescriptor,
} from '../../../../settings/provider-model-catalog-service.ts';
type Props = {
  session: SettingsSession;
  projectRoot: string;
  assetProviders: AssetProviderHealth[];
  codex: CodexStudioState | null;
  busy: boolean;
  onKnowledgeProposed: (change: StudioChangeSet) => void;
  updateSetting: (
    key: string,
    value: unknown,
    companionPatch?: Record<string, unknown>,
  ) => Promise<void>;
  updateAssetRoute: (
    kind: GenerationToolId,
    route: { providerId: string; credentialRef?: string; modelId: string },
  ) => void;
  refreshCredentialModels: (
    providerId: string,
    credentialId: string,
    refresh?: boolean,
  ) => Promise<ProviderModelCatalog | undefined>;
  removeCredential: (id: string) => Promise<void>;
  saveCredential: () => void;
  guarded: (operation: () => Promise<void>) => Promise<void>;
};
export function SettingsPanel({
  session: settingsSession,
  projectRoot,
  assetProviders,
  codex,
  busy,
  onKnowledgeProposed,
  updateSetting,
  updateAssetRoute,
  refreshCredentialModels,
  removeCredential,
  saveCredential,
  guarded,
}: Props) {
  const {
    credentialProviders,
    credentialDraft,
    modelCatalogs,
    settingsScope,
    settings,
    showCredentialManager,
    credentials,
    assetRoutes,
    modelCatalogLoading,
    modelCatalogErrors,
    manualGenerationModels,
  } = useSyncExternalStore(
    settingsSession.subscribe,
    settingsSession.getSnapshot,
  );
  const setShowCredentialManager = settingsSession.setShowCredentialManager;
  const setCredentialDraft = settingsSession.setCredentialDraft;
  const setManualGenerationModels = settingsSession.setManualGenerationModels;
  const setAssetRoutes = settingsSession.setAssetRoutes;
  const settingString = (key: string, fallback: string) =>
    typeof settings?.values[key] === 'string'
      ? (settings.values[key] as string)
      : fallback;

  const selectedCredentialProvider = credentialProviders.find(
    (provider) => provider.id === credentialDraft.provider,
  );
  const credentialDraftComplete = Boolean(
    selectedCredentialProvider &&
    credentialDraft.label.trim() &&
    selectedCredentialProvider.fields.every(
      (field) => !field.required || credentialDraft.fields[field.id]?.trim(),
    ),
  );
  const generationProviderIds = [
    ...credentialProviders.map((provider) => provider.id),
    ...assetProviders
      .filter((provider) => provider.testOnly)
      .map((provider) => provider.id),
  ].filter((providerId, index, values) => values.indexOf(providerId) === index);
  const modelsForTool = (
    tool: GenerationToolDefinition,
    providerId: string,
    credentialId: string,
  ): ProviderModelDescriptor[] => {
    if (providerId !== 'local-placeholder')
      return providerCatalogModels(
        modelCatalogs[credentialId],
        providerId,
        credentialId,
        tool.id,
      );
    if (!tool.modelKind) return [];
    return (
      assetProviders
        .find((provider) => provider.id === providerId)
        ?.models.filter((model) => model.kind === tool.modelKind)
        .map((model) => ({
          id: model.id,
          label: model.label,
          author: providerId,
          capabilities: [tool.id],
        })) ?? []
    );
  };

  return (
    <div className="settings-editor">
      <header>
        <Settings />
        <div>
          <h2>
            {settingsScope === 'studio'
              ? 'Studio 设置'
              : settingsScope === 'project'
                ? '项目设置'
                : settingsScope === 'agent'
                  ? 'Agent 设置'
                  : 'AI 工具'}
          </h2>
          <p>
            {settingsScope === 'studio'
              ? '全局用户作用域 · 保存在系统应用数据目录'
              : settingsScope === 'project'
                ? '版本化项目作用域 · 可由人类和 Codex 审查'
                : settingsScope === 'agent'
                  ? '模型、权限、上下文、Goal 与 Plan 默认值'
                  : 'MCP、Skills、生成提供商与系统凭据引用'}
          </p>
        </div>
      </header>
      {settingsScope === 'studio' && (
        <>
          <label>
            <span>
              界面语言
              <small>0.3.0 Preview 仅提供简体中文；其他语言明确不可用。</small>
            </span>
            <select
              value={settingString('locale', 'zh-CN')}
              disabled
              title="0.3.0 Preview 仅提供简体中文界面"
            >
              <option value="zh-CN">简体中文</option>
            </select>
          </label>
          <label>
            <span>
              自动保存<small>切换文档或失去焦点时保存。</small>
            </span>
            <select
              value={settingString('autosave', 'off')}
              onChange={(event) =>
                void updateSetting('autosave', event.target.value)
              }
            >
              <option value="off">关闭</option>
              <option value="focus">失去焦点</option>
              <option value="delay">延迟保存</option>
            </select>
          </label>
          <StorageCleanupSetting busy={busy} />
          <ExternalArtSettings />
        </>
      )}
      {settingsScope === 'project' && (
        <>
          <WaterRayTracingSetting key={projectRoot} />
          <label>
            <span>
              固定 Tick 频率<small>权威模拟每秒执行次数。</small>
            </span>
            <input
              type="number"
              min="1"
              max="1000"
              value={Number(settings?.values.tickRate ?? 60)}
              onChange={(event) =>
                void updateSetting('tickRate', event.target.valueAsNumber)
              }
            />
          </label>
          <label>
            <span>
              启动 Scene<small>运行 Game 时首先载入。</small>
            </span>
            <input
              value={settingString('startupScene', '')}
              onChange={(event) =>
                void updateSetting('startupScene', event.target.value)
              }
            />
          </label>
          <label>
            <span>
              Renderer adapter
              <small>
                Studio 预览使用 WebGL2，Player 使用 wgpu；共享 RenderSnapshot。
              </small>
            </span>
            <select disabled title="0.3.0 Preview 的渲染适配器固定">
              <option>WebGL2 / wgpu（固定）</option>
            </select>
          </label>
          <label>
            <span>
              构建目标
              <small>在「构建」活动中选择平台并生成安装包。</small>
            </span>
            <output>本机桌面 · Android ARM64</output>
          </label>
        </>
      )}
      {settingsScope === 'agent' && (
        <>
          <label>
            <span>
              Agent 默认模式
              <small>新对话使用 Ask、Plan、Agent 或 Goal。</small>
            </span>
            <select
              value={settingString('defaultMode', 'agent')}
              onChange={(event) =>
                void updateSetting('defaultMode', event.target.value)
              }
            >
              <option value="ask">Ask</option>
              <option value="plan">Plan</option>
              <option value="agent">Agent</option>
              <option value="goal">Goal</option>
            </select>
          </label>
          <DevelopmentPermissionControls
            key={`settings:${codex?.projectRoot}`}
            state={codex}
          />
          <label>
            <span>
              推理强度<small>新 turn 的默认 reasoning effort。</small>
            </span>
            <select
              value={settingString('reasoningEffort', 'medium')}
              onChange={(event) =>
                void updateSetting('reasoningEffort', event.target.value)
              }
            >
              {['low', 'medium', 'high', 'xhigh'].map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>
              Goal token budget<small>留空表示不限制项目 Goal。</small>
            </span>
            <input
              type="number"
              min="1"
              value={Number(settings?.values.goalTokenBudget ?? 0) || ''}
              placeholder="不限制"
              onChange={(event) =>
                void updateSetting(
                  'goalTokenBudget',
                  event.target.value ? event.target.valueAsNumber : null,
                )
              }
            />
          </label>
          <label>
            <span>
              Goal 模式<small>控制 Copilot 是否允许新建持久 Goal。</small>
            </span>
            <select
              value={settings?.values.goalEnabled === false ? 'off' : 'on'}
              onChange={(event) =>
                void updateSetting('goalEnabled', event.target.value === 'on')
              }
            >
              <option value="on">启用</option>
              <option value="off">停用</option>
            </select>
          </label>
          <label>
            <span>
              显示 Plan<small>控制 Copilot 顶部是否显示执行计划。</small>
            </span>
            <select
              value={settings?.values.planVisible === false ? 'off' : 'on'}
              onChange={(event) =>
                void updateSetting('planVisible', event.target.value === 'on')
              }
            >
              <option value="on">显示</option>
              <option value="off">隐藏</option>
            </select>
          </label>
          <label>
            <span>
              上下文范围<small>选择默认附加项目、Scene 或当前文件。</small>
            </span>
            <select
              value={settingString('contextScope', 'project')}
              onChange={(event) =>
                void updateSetting('contextScope', event.target.value)
              }
            >
              <option value="project">整个项目</option>
              <option value="scene">当前 Scene</option>
              <option value="file">当前文件</option>
            </select>
          </label>
        </>
      )}
      {settingsScope === 'ai-tools' && (
        <div className="ai-tools-settings">
          <section className="settings-section">
            <header className="settings-section-header">
              <div>
                <strong>Agent 工具接入</strong>
                <small>控制 Codex 是否获取引擎工具和项目工作流。</small>
              </div>
            </header>
            <label className="settings-field-row">
              <span>
                Engine MCP
                <small>切换后保留旧对话，新对话采用新配置。</small>
              </span>
              <select
                value={settings?.values.mcpEnabled === false ? 'off' : 'on'}
                onChange={(event) =>
                  void updateSetting('mcpEnabled', event.target.value === 'on')
                }
              >
                <option value="on">启用</option>
                <option value="off">停用</option>
              </select>
            </label>
            <label className="settings-field-row">
              <span>
                项目 Skills<small>加载项目内引擎与美术工作流说明。</small>
              </span>
              <select
                value={
                  settings?.values.projectSkillsEnabled === false ? 'off' : 'on'
                }
                onChange={(event) =>
                  void updateSetting(
                    'projectSkillsEnabled',
                    event.target.value === 'on',
                  )
                }
              >
                <option value="on">启用</option>
                <option value="off">停用</option>
              </select>
            </label>
          </section>

          <ModelKnowledgeUpgradePanel
            key={projectRoot}
            onProposed={onKnowledgeProposed}
          />
          <section className="settings-section credential-vault-section">
            <header className="settings-section-header">
              <div>
                <strong>凭证管理</strong>
                <small>
                  选择供应商后填写对应表单；同一供应商可保存多个命名凭证。
                </small>
              </div>
              <button
                className="settings-section-action"
                onClick={() => setShowCredentialManager((value) => !value)}
              >
                {showCredentialManager ? '收起' : '管理凭据'}
              </button>
            </header>
            <p className="settings-section-summary">
              已保存 {credentials.length} 个凭据，密文不会写入游戏项目或传给
              Agent。
            </p>
            {showCredentialManager && (
              <div className="credential-manager">
                <header>
                  <ShieldCheck />
                  <div>
                    <strong>系统安全凭据</strong>
                    <small>密文保存在 Studio 用户目录，保存后不可回读。</small>
                  </div>
                </header>
                {credentials.map((credential) => (
                  <div className="credential-row" key={credential.id}>
                    <div>
                      <strong>{credential.label}</strong>
                      <small>
                        {providerDisplayName(credential.provider)} ·{' '}
                        {credential.configuredSecretFields.join('、')} 已设置
                      </small>
                      {Object.entries(credential.configuration)
                        .filter(([, value]) => value)
                        .slice(0, 2)
                        .map(([key, value]) => (
                          <small key={key}>
                            {key}: {value}
                          </small>
                        ))}
                    </div>
                    <CredentialDeleteButton
                      onDelete={() => removeCredential(credential.id)}
                    />
                  </div>
                ))}
                {credentials.length === 0 && <p>尚未配置凭据。</p>}
                <div className="credential-form">
                  <select
                    aria-label="凭据所属供应商"
                    value={credentialDraft.provider}
                    onChange={(event) => {
                      const providerId = event.target.value;
                      const definition = credentialProviders.find(
                        (provider) => provider.id === providerId,
                      );
                      setCredentialDraft((value) => ({
                        ...value,
                        provider: providerId,
                        fields: Object.fromEntries(
                          (definition?.fields ?? []).map((field) => [
                            field.id,
                            field.defaultValue ?? '',
                          ]),
                        ),
                      }));
                    }}
                  >
                    <option value="">选择供应商</option>
                    {credentialProviders.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.label}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="凭据名称"
                    placeholder="显示名称"
                    value={credentialDraft.label}
                    onChange={(event) =>
                      setCredentialDraft((value) => ({
                        ...value,
                        label: event.target.value,
                      }))
                    }
                  />
                  {selectedCredentialProvider && (
                    <div className="credential-provider-fields">
                      <p>{selectedCredentialProvider.description}</p>
                      {selectedCredentialProvider.fields.map((field) => (
                        <label key={field.id}>
                          <span>{field.label}</span>
                          {field.kind === 'select' ? (
                            <select
                              aria-label={field.label}
                              value={credentialDraft.fields[field.id] ?? ''}
                              onChange={(event) =>
                                setCredentialDraft((value) => ({
                                  ...value,
                                  fields: {
                                    ...value.fields,
                                    [field.id]: event.target.value,
                                  },
                                }))
                              }
                            >
                              {field.options?.map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              aria-label={field.label}
                              type={
                                field.kind === 'password' ? 'password' : 'text'
                              }
                              autoComplete="off"
                              placeholder={field.placeholder}
                              value={credentialDraft.fields[field.id] ?? ''}
                              onChange={(event) =>
                                setCredentialDraft((value) => ({
                                  ...value,
                                  fields: {
                                    ...value.fields,
                                    [field.id]: event.target.value,
                                  },
                                }))
                              }
                            />
                          )}
                        </label>
                      ))}
                      <small>密钥保存后仅显示“已设置”，不会回读到界面。</small>
                    </div>
                  )}
                  <button
                    disabled={!credentialDraftComplete || busy}
                    onClick={saveCredential}
                  >
                    <ShieldCheck /> 加密保存
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="settings-section generation-tools-section">
            <header className="settings-section-header">
              <div>
                <strong>生成工具</strong>
                <small>
                  供应商、调用凭证和模型分别选择；模型目录来自供应商接口或明确标注的官方文档。
                </small>
              </div>
            </header>
            <div className="generation-tool-list">
              {generationTools.map((tool) => {
                const route = assetRoutes[tool.id];
                const providerId = route?.providerId ?? '';
                const providerCredentials = credentials.filter(
                  (credential) => credential.provider === providerId,
                );
                const credentialId = providerCredentials.some(
                  (credential) => credential.id === route?.credentialRef,
                )
                  ? (route?.credentialRef ?? '')
                  : (providerCredentials[0]?.id ?? '');
                const providerModels = modelsForTool(
                  tool,
                  providerId,
                  credentialId,
                );
                const isLocal = providerId === 'local-placeholder';
                const catalog = credentialId
                  ? modelCatalogs[credentialId]
                  : undefined;
                const loading = modelCatalogLoading.includes(credentialId);
                const catalogError = modelCatalogErrors[credentialId];
                const modelId = route?.modelId ?? '';
                const modelInCatalog = providerModels.some(
                  (model) => model.id === modelId,
                );
                const usesManualModel =
                  !isLocal &&
                  (Boolean(manualGenerationModels[tool.id]) ||
                    Boolean(
                      modelId && (catalog || catalogError) && !modelInCatalog,
                    ));
                const modelSource = isLocal
                  ? 'local-catalog'
                  : usesManualModel
                    ? 'manual'
                    : (catalog?.source ?? (catalogError ? 'error' : 'pending'));
                const adapterReady = generationToolAdapterReady({
                  toolId: tool.id,
                  providerId,
                  modelId,
                  hasStaticModelKind: Boolean(
                    tool.modelKind &&
                    assetProviders
                      .find((provider) => provider.id === providerId)
                      ?.models.some((model) => model.kind === tool.modelKind),
                  ),
                });
                const canApply = Boolean(
                  providerId && modelId.trim() && (isLocal || credentialId),
                );
                return (
                  <div
                    className="generation-tool-row"
                    data-tool-capability={tool.id}
                    key={tool.id}
                  >
                    <div>
                      <strong>{tool.label}</strong>
                      <small>{tool.description}</small>
                    </div>
                    <div className="generation-tool-control">
                      <label>
                        <span>供应商</span>
                        <select
                          className="generation-tool-provider"
                          aria-label={`${tool.label}供应商`}
                          value={providerId}
                          onChange={(event) => {
                            const nextProviderId = event.target.value;
                            const nextCredentialId =
                              credentials.find(
                                (credential) =>
                                  credential.provider === nextProviderId,
                              )?.id ?? '';
                            const nextModels = modelsForTool(
                              tool,
                              nextProviderId,
                              nextCredentialId,
                            );
                            setManualGenerationModels((current) => ({
                              ...current,
                              [tool.id]: false,
                            }));
                            setAssetRoutes((current) => ({
                              ...current,
                              [tool.id]: {
                                providerId: nextProviderId,
                                credentialRef: nextCredentialId || undefined,
                                modelId: nextModels[0]?.id ?? '',
                              },
                            }));
                            if (nextCredentialId)
                              void refreshCredentialModels(
                                nextProviderId,
                                nextCredentialId,
                              );
                          }}
                        >
                          <option value="">选择供应商</option>
                          {generationProviderIds.map((candidate) => (
                            <option key={candidate} value={candidate}>
                              {providerDisplayName(candidate)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>调用凭证</span>
                        <select
                          className="generation-tool-credential"
                          aria-label={`${tool.label}调用凭证`}
                          disabled={!providerId || isLocal}
                          value={isLocal ? '' : credentialId}
                          onChange={(event) => {
                            const nextCredentialId = event.target.value;
                            const nextModels = modelsForTool(
                              tool,
                              providerId,
                              nextCredentialId,
                            );
                            setManualGenerationModels((current) => ({
                              ...current,
                              [tool.id]: false,
                            }));
                            setAssetRoutes((current) => ({
                              ...current,
                              [tool.id]: {
                                providerId,
                                credentialRef: nextCredentialId,
                                modelId: nextModels[0]?.id ?? '',
                              },
                            }));
                            void refreshCredentialModels(
                              providerId,
                              nextCredentialId,
                            );
                          }}
                        >
                          <option value="">
                            {isLocal ? '不需要凭证' : '选择凭证'}
                          </option>
                          {providerCredentials.map((credential) => (
                            <option key={credential.id} value={credential.id}>
                              {credential.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div
                        className="generation-tool-model-field"
                        data-model-source={modelSource}
                      >
                        <span className="generation-tool-model-heading">
                          <span>模型</span>
                          {!isLocal && (
                            <button
                              type="button"
                              className="model-mode-button"
                              disabled={
                                !credentialId ||
                                (usesManualModel && providerModels.length === 0)
                              }
                              onClick={() => {
                                const manual = !usesManualModel;
                                setManualGenerationModels((current) => ({
                                  ...current,
                                  [tool.id]: manual,
                                }));
                                if (!manual) {
                                  setAssetRoutes((current) => ({
                                    ...current,
                                    [tool.id]: {
                                      providerId,
                                      credentialRef: credentialId || undefined,
                                      modelId: providerModels[0]?.id ?? '',
                                    },
                                  }));
                                }
                              }}
                            >
                              {usesManualModel ? '使用接口目录' : '手动模型 ID'}
                            </button>
                          )}
                        </span>
                        {usesManualModel ? (
                          <input
                            className="generation-tool-model generation-tool-model-manual"
                            aria-label={`${tool.label}手动模型 ID`}
                            placeholder="输入供应商接受的模型 ID"
                            value={modelId}
                            onChange={(event) => {
                              setManualGenerationModels((current) => ({
                                ...current,
                                [tool.id]: true,
                              }));
                              setAssetRoutes((current) => ({
                                ...current,
                                [tool.id]: {
                                  providerId,
                                  credentialRef: credentialId || undefined,
                                  modelId: event.target.value,
                                },
                              }));
                            }}
                          />
                        ) : (
                          <select
                            className="generation-tool-model"
                            aria-label={`${tool.label}供应商接口模型`}
                            disabled={!isLocal && (!credentialId || loading)}
                            value={modelInCatalog ? modelId : ''}
                            onChange={(event) =>
                              setAssetRoutes((current) => ({
                                ...current,
                                [tool.id]: {
                                  providerId,
                                  credentialRef: credentialId || undefined,
                                  modelId: event.target.value,
                                },
                              }))
                            }
                          >
                            <option value="">
                              {loading
                                ? '正在读取供应商模型…'
                                : providerModels.length === 0
                                  ? '没有接口返回的兼容模型'
                                  : '选择接口返回的模型'}
                            </option>
                            {providerModels.map((model) => (
                              <option key={model.id} value={model.id}>
                                {model.label === model.id
                                  ? model.id
                                  : `${model.label} · ${model.id}`}
                              </option>
                            ))}
                          </select>
                        )}
                        <small className="generation-tool-model-source">
                          {catalog?.source === 'documented-catalog'
                            ? '来源：Tripo 官方文档目录 · 不代表账号已验证'
                            : isLocal
                              ? `来源：内置本地测试目录 · ${providerModels.length} 个模型`
                              : usesManualModel
                                ? manualGenerationModels[tool.id]
                                  ? '来源：手动模型 ID · 不作为接口返回模型显示'
                                  : '当前项目值（供应商接口未返回）· 已进入手动模式'
                                : catalogError
                                  ? `供应商接口读取失败：${catalogError}`
                                  : loading
                                    ? '正在调用供应商模型目录接口'
                                    : catalog
                                      ? `来源：供应商接口 · 当前能力 ${providerModels.length} / 全部 ${catalog.models.length} · ${providerCatalogTime(catalog.fetchedAt)}`
                                      : '尚未读取供应商模型目录'}
                        </small>
                      </div>
                      <div className="generation-tool-actions">
                        <button
                          disabled={!credentialId || loading || isLocal}
                          title="重新调用供应商模型列表接口"
                          onClick={() =>
                            void refreshCredentialModels(
                              providerId,
                              credentialId,
                              true,
                            )
                          }
                        >
                          <RotateCcw /> {loading ? '读取中' : '刷新模型'}
                        </button>
                        <button
                          disabled={!canApply || busy}
                          onClick={() =>
                            updateAssetRoute(tool.id, {
                              providerId,
                              credentialRef: credentialId || undefined,
                              modelId: modelId.trim(),
                            })
                          }
                        >
                          应用
                        </button>
                      </div>
                      <small
                        className={`generation-tool-status ${canApply && adapterReady ? 'ready' : 'unavailable'}`}
                        title={catalogError}
                      >
                        {!providerId
                          ? '请选择供应商'
                          : !isLocal && !credentialId
                            ? '该供应商还没有凭证'
                            : catalogError && !usesManualModel
                              ? '模型目录读取失败，可切换手动模型 ID'
                              : loading
                                ? '正在从供应商读取模型目录'
                                : !modelId
                                  ? `已发现 ${providerModels.length} 个兼容模型`
                                  : adapterReady
                                    ? usesManualModel
                                      ? '手动模型路由已就绪'
                                      : `已就绪 · ${providerModels.length} 个接口模型`
                                    : '路由可配置 · 执行适配器待接入'}
                      </small>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="settings-section generation-policy-section">
            <header className="settings-section-header">
              <div>
                <strong>执行策略</strong>
                <small>仅控制远程生成调用；候选素材导入仍可审阅。</small>
              </div>
            </header>
          </section>
        </div>
      )}
      <button
        className="settings-reset"
        onClick={() => {
          if (window.confirm(`重置 ${settingsScope} 设置？`))
            void guarded(async () => {
              await settingsSession.reset(settingsScope);
            });
        }}
      >
        <RotateCcw /> 重置当前作用域
      </button>
    </div>
  );
}
