import type { StudioDesktopApi } from '../../../contracts.ts';
import type { StudioSettingsScope, StudioSettingsSnapshot } from '../../../../settings/studio-settings-service.ts';
import type { CredentialSummary } from '../../../../settings/credential-vault-service.ts';
import type { CredentialProviderDefinition } from '../../../../settings/credential-provider-definitions.ts';
import type { ProviderModelCatalog } from '../../../../settings/provider-model-catalog-service.ts';
import type { CommandResult } from '../../../../contracts/commands/result.ts';
import { generationTools, providerCatalogModels, type GenerationToolId } from './generation-tools.ts';

type Route = { providerId: string; credentialRef?: string; modelId: string };
type Snapshot = Readonly<{
  settingsScope: StudioSettingsScope;
  settings: StudioSettingsSnapshot | null;
  studioPreferences: Record<string, unknown>;
  agentPreferences: Record<string, unknown>;
  aiToolPreferences: Record<string, unknown>;
  credentials: CredentialSummary[];
  credentialProviders: CredentialProviderDefinition[];
  showCredentialManager: boolean;
  credentialDraft: {
    provider: string;
    label: string;
    fields: Record<string, string>;
  };
  modelCatalogs: Record<string, ProviderModelCatalog>;
  modelCatalogLoading: string[];
  modelCatalogErrors: Record<string, string>;
  manualGenerationModels: Partial<Record<GenerationToolId, boolean>>;
  assetRoutes: Partial<Record<GenerationToolId, Route>>;
}>;
type Update<T> = T | ((current: T) => T);
const unwrap = <T>(result: CommandResult<T>): T => {
  if (!result.ok)
    throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.value;
};

/** Project-scoped projection. Durable settings and encrypted secrets remain in the host. */
export class SettingsSession {
  #ports: StudioDesktopApi['settings'];
  #epoch = 0;
  #active = false;
  #reads = new Map<StudioSettingsScope, number>();
  #writes = new Map<
    StudioSettingsScope,
    Promise<StudioSettingsSnapshot | undefined>
  >();
  #catalogReads = new Map<string, number>();
  #credentialRead = 0;
  #dirtyRoutes = new Set<GenerationToolId>();
  #listeners = new Set<() => void>();
  #snapshot: Snapshot = {
    settingsScope: 'studio',
    settings: null,
    studioPreferences: { locale: 'zh-CN', autosave: 'off' },
    agentPreferences: { defaultMode: 'agent', contextScope: 'project' },
    aiToolPreferences: { mcpEnabled: true, projectSkillsEnabled: true },
    credentials: [],
    credentialProviders: [],
    showCredentialManager: false,
    credentialDraft: { provider: '', label: '', fields: {} },
    modelCatalogs: {},
    modelCatalogLoading: [],
    modelCatalogErrors: {},
    manualGenerationModels: {},
    assetRoutes: {
      image: { providerId: 'openai', modelId: 'gpt-image-2' },
      speechGeneration: {
        providerId: 'aliyun-bailian',
        modelId: 'qwen-audio-3.0-tts-flash',
      },
    },
  };
  constructor(ports: StudioDesktopApi['settings']) {
    this.#ports = ports;
  }
  getSnapshot = (): Snapshot => this.#snapshot;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  #patch(patch: Partial<Snapshot>) {
    if (!this.#active) return;
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener();
  }
  #current(epoch: number) {
    return this.#active && epoch === this.#epoch;
  }
  async #ownedResult<T>(
    epoch: number,
    operation: () => Promise<CommandResult<T>>,
  ) {
    if (!this.#current(epoch)) return;
    try {
      const result = await operation();
      if (!this.#current(epoch)) return;
      return unwrap(result);
    } catch (error) {
      if (this.#current(epoch)) throw error;
    }
  }
  connect() {
    const epoch = ++this.#epoch;
    this.#active = true;
    // Transport promises may outlive the view; a new owner must not await them.
    this.#writes.clear();
    this.#patch({ modelCatalogLoading: [] });
    return () => {
      if (!this.#current(epoch)) return;
      this.#patch({
        credentialDraft: { provider: '', label: '', fields: {} },
        modelCatalogLoading: [],
      });
      this.#active = false;
      this.#epoch++;
      this.#writes.clear();
    };
  }
  setScope = (settingsScope: StudioSettingsScope) => {
    if (settingsScope === this.#snapshot.settingsScope) return;
    this.#patch({ settingsScope, settings: null });
  };
  setShowCredentialManager = (update: Update<boolean>) =>
    this.#set('showCredentialManager', update);
  setCredentialDraft = (update: Update<Snapshot['credentialDraft']>) =>
    this.#set('credentialDraft', update);
  setManualGenerationModels = (
    update: Update<Snapshot['manualGenerationModels']>,
  ) => this.#set('manualGenerationModels', update);
  setAssetRoutes = (update: Update<Snapshot['assetRoutes']>) => {
    if (!this.#active) return;
    const current = this.#snapshot.assetRoutes;
    const next = typeof update === 'function' ? update(current) : update;
    for (const tool of generationTools) {
      if (next[tool.id] !== current[tool.id]) this.#dirtyRoutes.add(tool.id);
    }
    this.#patch({ assetRoutes: next });
  };
  acknowledgeAssetRoute(kind: GenerationToolId, route: Route) {
    const current = this.#snapshot.assetRoutes[kind];
    if (
      current?.providerId === route.providerId &&
      current?.credentialRef === route.credentialRef &&
      current?.modelId.trim() === route.modelId
    ) {
      this.#patch({
        assetRoutes: { ...this.#snapshot.assetRoutes, [kind]: route },
      });
    }
  }
  #set<K extends keyof Snapshot>(key: K, update: Update<Snapshot[K]>) {
    this.#patch({
      [key]:
        typeof update === 'function' ? update(this.#snapshot[key]) : update,
    });
  }
  #acceptSettings(value: StudioSettingsSnapshot) {
    const key = (
      {
        studio: 'studioPreferences',
        agent: 'agentPreferences',
        'ai-tools': 'aiToolPreferences',
      } as const
    )[value.scope as Exclude<StudioSettingsScope, 'project'>];
    this.#patch({
      ...(key ? { [key]: value.values } : {}),
      ...(this.#snapshot.settingsScope === value.scope
        ? { settings: value }
        : {}),
    });
  }
  applyAssetRouting = (source: string) => {
    const document = JSON.parse(source) as {
      routes?: Partial<
        Record<
          GenerationToolId,
          {
            providerId?: string;
            credentialRef?: string;
            modelId?: string;
          }
        >
      >;
    };
    this.#set('assetRoutes', (current) => {
      const next = { ...current };
      for (const tool of generationTools) {
        const configured = document.routes?.[tool.id];
        if (configured?.providerId && configured.modelId) {
          if (this.#dirtyRoutes.has(tool.id)) {
            const draft = current[tool.id];
            if (
              draft?.providerId !== configured.providerId ||
              draft?.credentialRef !== configured.credentialRef ||
              draft?.modelId !== configured.modelId
            )
              continue;
            this.#dirtyRoutes.delete(tool.id);
          }
          next[tool.id] = {
            providerId: configured.providerId,
            credentialRef: configured.credentialRef,
            modelId: configured.modelId,
          };
        }
      }
      next.image ??= {
        providerId: 'openai',
        modelId: 'gpt-image-2',
      };
      next.speechGeneration ??= {
        providerId: 'aliyun-bailian',
        modelId: 'qwen-audio-3.0-tts-flash',
      };
      return next;
    });
  };
  async load(
    scope: StudioSettingsScope,
  ): Promise<StudioSettingsSnapshot | undefined> {
    if (!this.#active) return;
    const epoch = this.#epoch;
    // A read must observe all queued writes for this scope before publishing.
    while (this.#writes.has(scope)) {
      await this.#writes.get(scope)?.catch(() => undefined);
      if (!this.#current(epoch)) return;
    }
    const revision = (this.#reads.get(scope) ?? 0) + 1;
    this.#reads.set(scope, revision);
    try {
      const value = unwrap(await this.#ports.get(scope));
      if (!this.#current(epoch) || this.#reads.get(scope) !== revision) return;
      this.#acceptSettings(value);
      return value;
    } catch (error) {
      if (this.#current(epoch) && this.#reads.get(scope) === revision)
        throw error;
    }
  }
  async update(scope: StudioSettingsScope, patch: Record<string, unknown>) {
    const captured = structuredClone(patch);
    return this.#write(scope, () => this.#ports.update(scope, captured));
  }
  async reset(scope: StudioSettingsScope) {
    return this.#write(scope, () => this.#ports.reset(scope));
  }
  async #write(
    scope: StudioSettingsScope,
    action: () => Promise<CommandResult<StudioSettingsSnapshot>>,
  ) {
    if (!this.#active) return;
    const epoch = this.#epoch;
    this.#reads.set(scope, (this.#reads.get(scope) ?? 0) + 1);
    const previous = this.#writes.get(scope);
    const pending = (async () => {
      if (previous) await previous.catch(() => undefined);
      if (!this.#current(epoch)) return;
      try {
        const value = unwrap(await action());
        if (!this.#current(epoch)) return;
        this.#acceptSettings(value);
        return value;
      } catch (error) {
        if (this.#current(epoch)) throw error;
      }
    })();
    this.#writes.set(scope, pending);
    try {
      return await pending;
    } finally {
      if (this.#writes.get(scope) === pending) this.#writes.delete(scope);
    }
  }
  async refreshCredentials() {
    if (!this.#active) return;
    const epoch = this.#epoch;
    const revision = ++this.#credentialRead;
    try {
      const [providers, credentials] = await Promise.all([
        this.#ports.credentials.providers(),
        this.#ports.credentials.list(),
      ]);
      if (!this.#current(epoch) || revision !== this.#credentialRead) return;
      const next = unwrap(credentials);
      this.#patch({
        credentialProviders: unwrap(providers),
        credentials: next,
      });
      return next;
    } catch (error) {
      if (this.#current(epoch) && revision === this.#credentialRead)
        throw error;
    }
  }
  async saveCredential() {
    if (!this.#active) return;
    const epoch = this.#epoch;
    const draft = this.#snapshot.credentialDraft;
    const provider = this.#snapshot.credentialProviders.find(
      (item) => item.id === draft.provider,
    );
    if (!provider) throw new Error('请先选择凭证供应商。');
    const missing = provider.fields.find(
      (field) => field.required && !draft.fields[field.id]?.trim(),
    );
    if (missing) throw new Error(`请填写${missing.label}。`);
    const fields = (secret: boolean) =>
      Object.fromEntries(
        provider.fields
          .filter((field) => Boolean(field.secret) === secret)
          .map((field) => [field.id, draft.fields[field.id] ?? '']),
      );
    const saved = await this.#ownedResult(epoch, () =>
      this.#ports.credentials.set({
        provider: draft.provider,
        label: draft.label,
        configuration: fields(false),
        secrets: fields(true),
      }),
    );
    if (!saved || !this.#current(epoch)) return;
    if (this.#snapshot.credentialDraft === draft)
      this.setCredentialDraft({ provider: '', label: '', fields: {} });
    await this.refreshCredentials();
    return this.#current(epoch) ? saved : undefined;
  }
  async removeCredential(id: string) {
    if (!this.#active) return false;
    const epoch = this.#epoch;
    await this.#ownedResult(epoch, () => this.#ports.credentials.remove(id));
    if (!this.#current(epoch)) return false;
    this.#catalogReads.set(id, (this.#catalogReads.get(id) ?? 0) + 1);
    const catalogs = { ...this.#snapshot.modelCatalogs };
    delete catalogs[id];
    const errors = { ...this.#snapshot.modelCatalogErrors };
    delete errors[id];
    this.#patch({
      modelCatalogs: catalogs,
      modelCatalogErrors: errors,
      modelCatalogLoading: this.#snapshot.modelCatalogLoading.filter(
        (key) => key !== id,
      ),
    });
    await this.refreshCredentials();
    return this.#current(epoch);
  }
  async discoverModels(
    providerId: string,
    credentialId: string,
    refresh = false,
  ) {
    if (!this.#active || !providerId || !credentialId) return;
    const epoch = this.#epoch;
    const revision = (this.#catalogReads.get(credentialId) ?? 0) + 1;
    this.#catalogReads.set(credentialId, revision);
    const current = () =>
      this.#current(epoch) && this.#catalogReads.get(credentialId) === revision;
    const errors = { ...this.#snapshot.modelCatalogErrors };
    delete errors[credentialId];
    this.#patch({
      modelCatalogLoading: [
        ...new Set([...this.#snapshot.modelCatalogLoading, credentialId]),
      ],
      modelCatalogErrors: errors,
    });
    try {
      const catalog = unwrap(
        await this.#ports.credentials.discoverModels({
          providerId,
          credentialId,
          refresh,
        }),
      );
      if (!current()) return;
      const routes = { ...this.#snapshot.assetRoutes };
      for (const tool of generationTools) {
        const route = routes[tool.id];
        if (
          !route ||
          route.providerId !== providerId ||
          route.credentialRef !== credentialId ||
          route.modelId ||
          this.#snapshot.manualGenerationModels[tool.id]
        )
          continue;
        const first = providerCatalogModels(
          catalog,
          providerId,
          credentialId,
          tool.id,
        )[0];
        if (first) routes[tool.id] = { ...route, modelId: first.id };
      }
      this.#patch({
        modelCatalogs: {
          ...this.#snapshot.modelCatalogs,
          [credentialId]: catalog,
        },
        assetRoutes: routes,
      });
      return catalog;
    } catch (error) {
      if (current())
        this.#patch({
          modelCatalogErrors: {
            ...this.#snapshot.modelCatalogErrors,
            [credentialId]:
              error instanceof Error ? error.message : String(error),
          },
        });
    } finally {
      if (current())
        this.#patch({
          modelCatalogLoading: this.#snapshot.modelCatalogLoading.filter(
            (id) => id !== credentialId,
          ),
        });
    }
  }
}
