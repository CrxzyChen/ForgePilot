/** Compare only disposable plain-data projections; work is bounded per patch. */
function sameAssetProjectionValue(
  left: unknown,
  right: unknown,
  budget: { remaining: number },
  depth = 0,
): boolean {
  if (--budget.remaining < 0 || depth > 32) return false;
  if (Object.is(left, right)) return true;
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  )
    return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  const prototype = Object.getPrototypeOf(left);
  if (
    prototype !== Object.getPrototypeOf(right) ||
    (prototype !== Object.prototype &&
      prototype !== Array.prototype &&
      prototype !== null)
  )
    return false;
  const keys = Object.keys(left),
    otherKeys = Object.keys(right);
  if (keys.length !== otherKeys.length || keys.length > budget.remaining)
    return false;
  for (const key of keys) {
    if (
      !Object.hasOwn(right, key) ||
      !sameAssetProjectionValue(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
        budget,
        depth + 1,
      )
    )
      return false;
  }
  return !Array.isArray(left) || left.length === (right as unknown[]).length;
}
import type {
  AssetGenerationCapability,
  AssetProviderHealth,
  StudioAssetJob,
} from '../../../../contracts/commands/asset-jobs.ts';
import type { StudioDesktopApi } from '../../../contracts.ts';
import {
  AssetPanelRequests,
  pollAfterCompletion,
  type AssetCandidatePreviewState,
} from './asset-panel-requests.ts';

export type AssetJobView =
  | 'review'
  | 'active'
  | 'attention'
  | 'imported'
  | 'all';
export const assetJobViews: Array<{ id: AssetJobView; label: string }> = [
  { id: 'review', label: '待审核' },
  { id: 'active', label: '进行中' },
  { id: 'attention', label: '需处理' },
  { id: 'imported', label: '已导入' },
  { id: 'all', label: '全部' },
];
export function assetJobMatchesView(
  job: StudioAssetJob,
  view: AssetJobView,
): boolean {
  if (view === 'all') return true;
  if (view === 'review')
    return ['awaitingReview', 'awaitingImportApproval'].includes(job.status);
  if (view === 'active')
    return ['queued', 'awaitingApproval', 'running'].includes(job.status);
  if (view === 'attention')
    return ['failed', 'cancelled', 'rejected'].includes(job.status);
  return job.status === 'imported';
}
export type AssetJobDraft = {
  kind: AssetGenerationCapability;
  providerId: string;
  credentialRef: string;
  modelId: string;
  parameters: Record<string, string | number | boolean>;
  prompt: string;
  outputName: string;
  variants: number;
};
type Snapshot = Readonly<{
  assetJobs: StudioAssetJob[];
  assetProviders: AssetProviderHealth[];
  assetJobView: AssetJobView;
  assetCandidatePreviews: Record<string, string>;
  assetCandidatePreviewStates: Record<string, AssetCandidatePreviewState>;
  assetJobDraft: AssetJobDraft;
  assetJobManualModel: boolean;
}>;
type Update<T> = T | ((current: T) => T);
export type AssetJobsPorts = {
  commands: Pick<
    StudioDesktopApi['workspace']['assetJobs'],
    | 'submit'
    | 'run'
    | 'retry'
    | 'cancel'
    | 'reject'
    | 'regenerate'
    | 'reconcile'
  >;
  list: () => Promise<StudioAssetJob[]>;
  providers: () => Promise<AssetProviderHealth[]>;
  preview: (jobId: string, candidateId: string) => Promise<string>;
  readRouting: () => Promise<string | null>;
  onRouting: (source: string) => void;
};

/** Owns the disposable UI projection; durable job/attempt state remains in the broker. */
export class AssetJobsSession {
  #ports: AssetJobsPorts;
  #requests: AssetPanelRequests | null = null;
  #stopPolling: (() => void) | undefined;
  #listeners = new Set<() => void>();
  #snapshot: Snapshot = {
    assetJobs: [],
    assetProviders: [],
    assetJobView: 'review',
    assetCandidatePreviews: {},
    assetCandidatePreviewStates: {},
    assetJobManualModel: false,
    assetJobDraft: {
      kind: 'image',
      providerId: 'local-placeholder',
      credentialRef: '',
      modelId: 'deterministic-image',
      parameters: {},
      prompt: '',
      outputName: 'generated-asset.png',
      variants: 2,
    },
  };
  constructor(ports: AssetJobsPorts) {
    this.#ports = ports;
  }
  setRoutingReceiver(onRouting: AssetJobsPorts['onRouting']): void {
    this.#ports.onRouting = onRouting;
  }
  getSnapshot = (): Snapshot => this.#snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  #patch(patch: Partial<Snapshot>): void {
    if (!this.#requests || this.#requests.disposed) return;
    const budget = { remaining: 4096 };
    if (
      (Object.keys(patch) as Array<keyof Snapshot>).every((key) =>
        sameAssetProjectionValue(this.#snapshot[key], patch[key], budget),
      )
    )
      return;
    this.#snapshot = { ...this.#snapshot, ...patch };
    for (const listener of this.#listeners) listener();
  }
  setView = (assetJobView: AssetJobView): void => {
    this.#patch({ assetJobView });
  };
  setManualModel = (assetJobManualModel: boolean): void => {
    this.#patch({ assetJobManualModel });
  };
  updateDraft = (update: Update<AssetJobDraft>): void => {
    this.#patch({
      assetJobDraft:
        typeof update === 'function'
          ? update(this.#snapshot.assetJobDraft)
          : update,
    });
  };
  /** Capture the original project lifetime before opening dialogs or awaiting commands. */
  actionsForCurrentLifetime() {
    const owner = this.#requests;
    const current = () =>
      Boolean(owner && !owner.disposed && owner === this.#requests);
    const invoke = async (
      action: () => ReturnType<AssetJobsPorts['commands']['run']>,
      after?: () => void,
    ) => {
      if (!current()) return undefined;
      try {
        const result = await action();
        if (!current()) return undefined;
        if (!result.ok)
          throw new Error(`${result.error.code}: ${result.error.message}`);
        after?.();
        await this.refresh();
        return current() ? result.value : undefined;
      } catch (error) {
        if (current()) throw error;
      }
    };
    return {
      submit: (credentialRef?: string) => {
        const draft = this.#snapshot.assetJobDraft;
        const input = structuredClone({
          ...draft,
          credentialRef: credentialRef || undefined,
        });
        return invoke(
          () => this.#ports.commands.submit(input),
          () => {
            if (this.#snapshot.assetJobDraft === draft)
              this.updateDraft({ ...draft, prompt: '' });
          },
        );
      },
      run: (id: string, retry = false) =>
        invoke(() =>
          retry ? this.#ports.commands.retry(id) : this.#ports.commands.run(id),
        ),
      cancel: (id: string) => invoke(() => this.#ports.commands.cancel(id)),
      reject: (id: string, candidateId: string, reason: string) =>
        invoke(() => this.#ports.commands.reject(id, candidateId, reason)),
      regenerate: (id: string, candidateId: string, instruction: string) =>
        invoke(() =>
          this.#ports.commands.regenerate(id, candidateId, instruction),
        ),
      reconcile: (id: string, outcome: 'confirmed-not-run' | 'confirmed-run') =>
        invoke(() => this.#ports.commands.reconcile(id, outcome)),
      current,
    };
  }
  connect(): () => void {
    this.#stopPolling?.();
    this.#stopPolling = undefined;
    this.#requests?.dispose();
    const requests = new AssetPanelRequests(
      this.#ports.preview,
      (previews) => this.#patch({ assetCandidatePreviews: previews }),
      Date.now,
      (states) => this.#patch({ assetCandidatePreviewStates: states }),
    );
    this.#requests = requests;
    this.#patch({
      assetCandidatePreviews: {},
      assetCandidatePreviewStates: {},
    });
    return () => {
      requests.dispose();
      if (this.#requests === requests) {
        this.#stopPolling?.();
        this.#stopPolling = undefined;
        this.#requests = null;
      }
    };
  }
  refresh = async (): Promise<void> => {
    const requests = this.#requests;
    if (!requests || requests.disposed) return;
    return requests.refresh(async () => {
      const [assetJobs, assetProviders] = await Promise.all([
        this.#ports.list(),
        this.#ports.providers(),
      ]);
      if (requests.disposed) return;
      this.#patch({ assetJobs, assetProviders });
      const routing = await this.#ports.readRouting();
      if (requests.disposed) return;
      if (routing !== null) this.#ports.onRouting(routing);
      this.updateDraft((current) => {
        const provider =
          assetProviders.find((item) => item.id === current.providerId) ??
          assetProviders[0];
        const model =
          provider?.models.find(
            (item) => item.id === current.modelId && item.kind === current.kind,
          ) ??
          (!current.modelId
            ? provider?.models.find((item) => item.kind === current.kind)
            : undefined);
        return provider
          ? {
              ...current,
              providerId: provider.id,
              modelId: model?.id ?? current.modelId,
              parameters: model
                ? { ...model.defaults, ...current.parameters }
                : current.parameters,
              variants: model
                ? Math.min(current.variants, model.maxVariants)
                : current.variants,
            }
          : current;
      });
      requests.updateCandidates(assetJobs);
    });
  };
  poll(active: boolean, onError: (error: unknown) => void): () => void {
    this.#stopPolling?.();
    const requests = this.#requests;
    if (!requests) return () => {};
    requests.setPreviewActive(active);
    // Only the mounted asset panel consumes this projection. Generation is
    // owned by the broker; reopening performs an immediate fresh read below.
    if (!active) return () => {};
    let stopped = false;
    const stop = pollAfterCompletion(this.refresh, (error) => {
      if (!stopped && !requests.disposed) onError(error);
    });
    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      stop();
      requests.setPreviewActive(false);
    };
    this.#stopPolling = cleanup;
    return cleanup;
  }
}
