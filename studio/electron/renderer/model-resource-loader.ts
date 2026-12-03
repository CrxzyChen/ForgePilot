import type { ModelResourcePreview, ModelResourcePreviewRequest } from '../model-import-preview-requests.ts';
import { loadImportedModelTextures } from './model-import-texture-loader.ts';
import { modelTextureResidency } from './model-texture-residency.ts';
import { texturePreviewSize, type ModelTexturePreviewMaxSide } from './model-texture-preview.ts';

export type ResourceTarget = {
  resourceId: string;
  expectedArtifactHash: string;
  textureMaxSide?: ModelTexturePreviewMaxSide;
};
export const resourcePreviewKey = (target: ResourceTarget) =>
  `${target.resourceId}@${target.expectedArtifactHash}`;
type TextureSet = Awaited<ReturnType<typeof loadImportedModelTextures>>;
export type ResourceLoadState = ResourceTarget & {
  key: string;
  status: 'queued' | 'loading' | 'ready' | 'error' | 'deferred';
  message?: string;
  data?: ModelResourcePreview;
  textures?: TextureSet;
};
export type ModelResourceMetadata = {
  bounds: { min: readonly number[]; max: readonly number[] } | null;
  outline: number;
};
export type ModelResourceDemand = (target: ResourceTarget, metadata: ModelResourceMetadata) => boolean;
type Usage = { payload: number; decoded: number; gpu: number };
type Entry = ResourceLoadState & {
  requestId: string;
  abort: AbortController;
  usage?: Usage;
  metadata?: ModelResourceMetadata;
  prepared?: ModelResourcePreview;
  lastUsed?: number;
};
const mib = 1024 * 1024;
const limits: Usage = {
  payload: 256 * mib,
  decoded: 256 * mib,
  gpu: 384 * mib,
};

/** Conservative retained numeric/encoded payload and GPU upload estimates, not
 * an OS process-memory guarantee. Worker and per-image limits apply separately. */
export function modelResourceUsage(data: ModelResourcePreview, maxSide?: ModelTexturePreviewMaxSide): Usage {
  texturePreviewSize({ width: 1, height: 1 }, maxSide);
  const decodedBytes = (image: ModelResourcePreview['preview']['images'][number]) => {
    if (maxSide === undefined) return image.decodedBytes;
    const size = texturePreviewSize(image, maxSide);
    if (image.decodedBytes !== image.width * image.height * 4)
      throw Error('模型资源贴图预算信息无效。');
    return size.width * size.height * 4;
  };
  const usage: Usage = { payload: 0, decoded: 0, gpu: 0 };
  for (const mesh of data.preview.draw.geometry.meshes) {
    usage.payload +=
      (mesh.positions.length +
        mesh.normals.length +
        mesh.uvs.length +
        mesh.indices.length) *
      8;
    usage.payload += (mesh.tangents?.length ?? 0) * 8;
    // Retained semantic IDs include UTF-16 text, references and string overhead.
    for (const id of mesh.sourceVertexIds ?? [])
      usage.payload += id.length * 2 + 32;
    if (mesh.tangents) usage.gpu += mesh.indices.length * 4 * 4;
    usage.gpu += mesh.indices.length * 11 * 4;
  }
  const images = new Map(
    data.preview.images.map((image) => [image.sha256, image]),
  );
  for (const image of images.values()) {
    usage.payload += image.bytes.byteLength;
    usage.decoded += decodedBytes(image);
  }
  for (const texture of modelTextureResidency(data.preview.draw)) {
    const image = images.get(texture.imageHash);
    if (!image) throw new Error('模型资源缺少贴图预算信息。');
    // Color space and sampler are actual distinct GPU bindings; bitmap decoding
    // above remains shared per image, independent of the number of roles.
    usage.gpu += decodedBytes(image) * 2;
  }
  if (
    Object.values(usage).some(
      (value) => !Number.isSafeInteger(value) || value < 0,
    )
  )
    throw new Error('模型资源预算信息无效。');
  return usage;
}
type Api = {
  load: (request: ModelResourcePreviewRequest) => Promise<ModelResourcePreview>;
  cancel: (requestId: string) => void;
};

/** Per-view lifetime, bounded requests, hash-bound cache; late results never replace a newer revision. */
export class ModelResourceLoader {
  private entries = new Map<string, Entry>();
  private readonly active = new Set<Entry>();
  private disposed = false;
  private sequence = 0;
  private accessSequence = 0;
  private readonly prefix = crypto.randomUUID().replaceAll('-', '');
  private readonly api: Api;
  private readonly changed: (states: ResourceLoadState[]) => void;
  private readonly decode: typeof loadImportedModelTextures;
  private readonly concurrency: 1 | 2;
  private demand?: ModelResourceDemand;
  constructor(
    api: Api,
    changed: (states: ResourceLoadState[]) => void,
    decode = loadImportedModelTextures,
    concurrency: 1 | 2 = 1,
  ) {
    if(concurrency!==1&&concurrency!==2)throw Error('MODEL_RESOURCE_CONCURRENCY_INVALID');
    this.api = api;
    this.changed = changed;
    this.decode = decode;
    this.concurrency = concurrency;
  }
  /** The view owns this predicate. Only hash-verified metadata can defer a load. */
  setDemand(demand?: ModelResourceDemand) {
    if (this.disposed) return;
    this.demand = demand;
    let changed = false;
    for (const [key, entry] of this.entries) {
      if (!entry.metadata || entry.status === 'error') continue;
      const needed = !demand || demand(entry, entry.metadata);
      if (needed && entry.status === 'deferred') {
        changed = true;
        entry.status = 'queued';
        entry.requestId = `resource_${this.prefix}_${this.sequence++}`;
        entry.abort = new AbortController();
      } else if (!needed && entry.status !== 'deferred') {
        changed = true;
        entry.abort.abort();
        this.api.cancel(entry.requestId);
        entry.textures?.close();
        // A pending decoder retains its old reservation and slot in active.
        // Completed source preparation may remain in the same payload budget;
        // decoded/GPU allocations are immediately retired.
        this.entries.set(key, {
          resourceId: entry.resourceId, expectedArtifactHash: entry.expectedArtifactHash,
          textureMaxSide: entry.textureMaxSide, key, status: 'deferred', metadata: entry.metadata,
          ...(entry.status === 'ready' ? { prepared: entry.prepared, lastUsed: entry.lastUsed,
            usage: { payload: entry.usage?.payload ?? 0, decoded: 0, gpu: 0 } } : {}),
          requestId: `resource_${this.prefix}_${this.sequence++}`, abort: new AbortController(),
        });
      }
    }
    if (changed) this.notify();
    this.pump();
  }
  setTargets(targets: readonly ResourceTarget[]) {
    if (this.disposed) return;
    const desired = new Map(
      targets.map((target) => [resourcePreviewKey(target), target]),
    );
    for (const [key, entry] of this.entries)
      if (!desired.has(key) || desired.get(key)!.textureMaxSide !== entry.textureMaxSide) {
        entry.abort.abort();
        this.api.cancel(entry.requestId);
        entry.textures?.close();
        this.entries.delete(key);
      }
    for (const [key, target] of desired)
      if (!this.entries.has(key))
        this.entries.set(key, {
          ...target,
          key,
          status: desired.size > 64 ? 'error' : 'queued',
          ...(desired.size > 64
            ? { message: '可见模型资源超过 64 个预览预算。' }
            : {}),
          requestId: `resource_${this.prefix}_${this.sequence++}`,
          abort: new AbortController(),
        });
    this.notify();
    this.pump();
  }
  retry() {
    if (this.disposed) return;
    if (this.entries.size > 64) {
      this.rejectQueued();
      return;
    }
    for (const entry of this.entries.values())
      if (entry.status === 'error') {
        entry.status = 'queued';
        entry.message = undefined;
        entry.abort = new AbortController();
        entry.requestId = `resource_${this.prefix}_${this.sequence++}`;
      }
    this.notify();
    this.pump();
  }
  refresh() {
    if (this.disposed) return;
    const targets = [...this.entries.values()].map(
      ({ resourceId, expectedArtifactHash, textureMaxSide }) => ({
        resourceId,
        expectedArtifactHash,
        ...(textureMaxSide === undefined ? {} : { textureMaxSide }),
      }),
    );
    this.setTargets([]);
    this.setTargets(targets);
  }
  dispose() {
    this.disposed = true;
    for (const entry of this.entries.values()) {
      entry.abort.abort();
      this.api.cancel(entry.requestId);
      entry.textures?.close();
    }
    this.entries.clear();
  }
  private notify() {
    if (!this.disposed)
      // Private warm data and budget/abort owners must not leak into React's
      // prior published states and accidentally extend an evicted cache lifetime.
      this.changed([...this.entries.values()].map(({ resourceId, expectedArtifactHash, textureMaxSide,
        key, status, message, data, textures }) => ({ resourceId, expectedArtifactHash, textureMaxSide,
        key, status, message, data, textures })));
  }
  private used(key: keyof Usage, except?: Entry) {
    return [...new Set([...this.entries.values(), ...this.active])].reduce(
      (total, item) => total + (item === except ? 0 : item.usage?.[key] ?? 0), 0);
  }
  private makePayloadRoom(bytes: number, except: Entry) {
    const evictable = [...this.entries.values()].filter(entry => entry !== except &&
      entry.status === 'deferred' && entry.prepared && !this.active.has(entry))
      .sort((a, b) => (a.lastUsed ?? 0) - (b.lastUsed ?? 0));
    for (const entry of evictable) {
      if (this.used('payload', except) + bytes <= limits.payload) break;
      entry.prepared = undefined;
      entry.usage = undefined;
    }
  }
  private pump() {
    if (this.disposed || this.active.size >= this.concurrency) return;
    const entry = [...this.entries.values()].find(
      (value) => value.status === 'queued',
    );
    if (!entry) return;
    if (this.entries.size > 64) {
      this.rejectQueued();
      return;
    }
    this.active.add(entry);
    entry.status = 'loading';
    this.notify();
    const current = () =>
      !this.disposed &&
      !entry.abort.signal.aborted &&
      this.entries.get(entry.key) === entry;
    void (async () => {
      let decoded: TextureSet | undefined;
      try {
        const cached = entry.prepared;
        const data = cached ?? await this.api.load({
          requestId: entry.requestId,
          resourceId: entry.resourceId,
          expectedArtifactHash: entry.expectedArtifactHash,
        });
        if (!current()) return;
        if (
          data.resourceId !== entry.resourceId ||
          data.artifactHash !== entry.expectedArtifactHash ||
          (!cached && data.requestId !== entry.requestId)
        )
          throw new Error('模型预览响应版本不一致。');
        const usage = modelResourceUsage(data, entry.textureMaxSide);
        if (this.demand) {
          const bounds = data.preview.draw.geometry.bounds;
          entry.metadata = {
            bounds: bounds ? { min: [...bounds.min], max: [...bounds.max] } : null,
            outline: Math.max(0, ...data.preview.draw.geometry.materials.map(m => Math.abs(m.outline?.width ?? 0))),
          };
          if (!this.demand(entry, entry.metadata)) {
            entry.status = 'deferred';
            this.makePayloadRoom(usage.payload, entry);
            if (this.used('payload', entry) + usage.payload <= limits.payload) {
              entry.prepared = data;
              entry.lastUsed = ++this.accessSequence;
              entry.usage = { payload: usage.payload, decoded: 0, gpu: 0 };
            }
            return;
          }
        }
        this.makePayloadRoom(usage.payload, entry);
        // A resized preview validates a full source bitmap first. Reserve that
        // transient alongside all retained previews and other active decoders.
        const scratch = entry.textureMaxSide === undefined ? 0 : Math.max(0, ...data.preview.images.map(image => {
          const size = texturePreviewSize(image, entry.textureMaxSide);
          return size.width !== image.width || size.height !== image.height ? image.decodedBytes : 0;
        }));
        const reservation = { ...usage, decoded: usage.decoded + scratch };
        for (const key of ['payload', 'decoded', 'gpu'] as const) {
          const used = this.used(key, entry);
          if (used + reservation[key] > limits[key])
            throw new Error(
              `可见模型资源超过 ${key} ${limits[key] / mib} MiB 预览预算；请减少可见资源或简化模型后重试。`,
            );
        }
        // Decode yields. Reserve first, including cancelled jobs whose decoder
        // still owns data, so another response cannot spend the same budget.
        entry.usage = reservation;
        decoded = await this.decode(
          { images: data.preview.images, textures: data.preview.draw.textures },
          entry.abort.signal,
          entry.textureMaxSide,
        );
        if (!current()) {
          decoded.close();
          return;
        }
        entry.data = data;
        entry.prepared = this.demand ? data : undefined;
        entry.lastUsed = ++this.accessSequence;
        entry.usage = usage;
        entry.textures = decoded;
        entry.status = 'ready';
      } catch (error) {
        decoded?.close();
        if (current()) {
          entry.status = 'error';
          entry.message =
            error instanceof Error ? error.message : String(error);
        }
      } finally {
        if (!current() || entry.status !== 'ready' && entry.status !== 'deferred') {
          entry.usage = undefined;
          entry.prepared = undefined;
        }
        this.active.delete(entry);
        this.notify();
        this.pump();
      }
    })();
    this.pump();
  }
  private rejectQueued() {
    for (const entry of this.entries.values())
      if (entry.status === 'queued' || entry.status === 'error') {
        entry.status = 'error';
        entry.message =
          '可见模型资源超过 64 个预览预算；请减少可见资源后重试。';
      }
    this.notify();
  }
}
