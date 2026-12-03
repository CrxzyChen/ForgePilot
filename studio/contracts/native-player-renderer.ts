import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';

export type RendererSource = { path: string; sha256: string };
export type PlayerRendererSnapshot = {
  format: 'native-player-renderer-resources/1'; tick: number; sourceTick: number | null;
  sourceSession: string | null; sourceGeneration: number | null; frame: number; deviceGeneration: number; backend: string;
  complete: boolean; droppedRecords: number; sourceAliasesTruncated: boolean; unattributedRecords: number;
  drawItemsTruncated: number; maxRecords: 256; maxReturnedBytes: 524288;
  records: { kind: 'mesh-static-payload' | 'standalone-texture-payload'; payloadBytes: number; sources: RendererSource[] }[];
  meshWork: { read_attempts: number; decoded_models: number; gpu_uploads: number; cache_hits: number };
  textureWork: { read_attempts: number; decoded_images: number; gpu_uploads: number; cache_hits: number };
  staticAssetPayloadBytes: number; ownedResourcePayloadBytes: number;
  dynamicPayloadBytes: { meshInstances: number; primitiveInstances: number; materialBindings: number; selectedAnimationOutputs: number; controller: number };
  scope: string; counterScope: string; dynamicPayloadAttribution: string; unaccountedCategories: string[]; qualification: 'NOT_EVALUATED';
};
const invalid = (): never => { throw new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid renderer resource snapshot.'); };
export type PlayerRendererSnapshotV2 = Omit<PlayerRendererSnapshot, 'format' | 'dynamicPayloadBytes'> & {
  format: 'native-player-renderer-resources/2';
  dynamicPayloadBytes: PlayerRendererSnapshot['dynamicPayloadBytes'] & { spriteInstances: number };
  spriteWork: { bufferAllocations: number; bufferReleases: number; outputUploads: number; outputBytes: number };
};
export type PlayerFrameTarget = {
  role: 'multisample-color' | 'multisample-depth' | 'shadow-depth';
  width: number; height: number; layers: 1; mipLevels: 1; samples: number;
  format: string; bytesPerTexel: number; payloadBytes: number;
};
export type PlayerRendererSnapshotV3 = Omit<PlayerRendererSnapshotV2, 'format'> & {
  format: 'native-player-renderer-resources/3'; frameTargets: PlayerFrameTarget[];
  frameTargetPayloadBytes: number; observedResourceAndTargetPayloadBytes: number; frameTargetScope: string;
};
export type PlayerRendererObservation = PlayerRendererSnapshot | PlayerRendererSnapshotV2 | PlayerRendererSnapshotV3;
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
function exact(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k))) return invalid();
  return v as Record<string, unknown>;
}
const text = (v: unknown, max: number): v is string => typeof v === 'string' && utf8ByteLength(v) > 0 && utf8ByteLength(v) <= max;
const sum = (values: number[]) => { const total = values.reduce((a,b) => a+b,0); if (!uint(total)) return invalid(); return total; };
export function validatePlayerRendererSnapshot(value: unknown): asserts value is PlayerRendererSnapshot {
  const v = exact(value, ['format','tick','sourceTick','sourceSession','sourceGeneration','frame','deviceGeneration','backend','complete','droppedRecords','sourceAliasesTruncated','unattributedRecords','drawItemsTruncated','maxRecords','maxReturnedBytes','records','meshWork','textureWork','staticAssetPayloadBytes','ownedResourcePayloadBytes','dynamicPayloadBytes','scope','counterScope','dynamicPayloadAttribution','unaccountedCategories','qualification']);
  if (v.format !== 'native-player-renderer-resources/1' || v.qualification !== 'NOT_EVALUATED' || v.maxRecords !== 256 || v.maxReturnedBytes !== 524288 ||
      !['tick','frame','deviceGeneration','droppedRecords','unattributedRecords','drawItemsTruncated','staticAssetPayloadBytes','ownedResourcePayloadBytes'].every(k => uint(v[k])) ||
      Number(v.frame) < 1 || Number(v.deviceGeneration) < 1 || (v.sourceTick !== null && (!uint(v.sourceTick) || v.sourceTick > Number(v.tick))) ||
      (v.sourceGeneration !== null && !uint(v.sourceGeneration)) || (v.sourceSession !== null && (!text(v.sourceSession,256) || !/^session:[A-Za-z0-9_-]+$/u.test(v.sourceSession))) ||
      !['Vulkan','Dx12','Metal','Gl','BrowserWebGpu','Noop'].includes(v.backend as string) || typeof v.complete !== 'boolean' || typeof v.sourceAliasesTruncated !== 'boolean' ||
      v.complete !== (v.droppedRecords === 0 && v.drawItemsTruncated === 0 && !v.sourceAliasesTruncated) ||
      !Array.isArray(v.records) || v.records.length > 256 || !text(v.scope,1024) || !text(v.counterScope,1024) || !text(v.dynamicPayloadAttribution,1024)) return invalid();
  const omitted = ['sprite-instance-buffers','other-ui-glyph-caches','transient-skinning-scratch','frame-targets','pipelines','driver-overhead'];
  if (!Array.isArray(v.unaccountedCategories) || v.unaccountedCategories.length !== omitted.length || new Set(v.unaccountedCategories).size !== omitted.length || v.unaccountedCategories.some(k => !omitted.includes(k))) return invalid();
  const bytes: number[] = []; let unknown = 0;
  for (const item of v.records) {
    const r = exact(item,['kind','payloadBytes','sources']);
    if (!['mesh-static-payload','standalone-texture-payload'].includes(r.kind as string) || !uint(r.payloadBytes) || !Array.isArray(r.sources) || r.sources.length > 32) return invalid();
    bytes.push(r.payloadBytes); if (!r.sources.length) unknown++;
    const seen = new Set<string>();
    for (const item of r.sources) {
      const a = exact(item,['path','sha256']);
      if (!text(a.path,1024) || /[\\:\p{Cc}]/u.test(a.path) || a.path.split('/').some(p => !p || p === '.' || p === '..') || typeof a.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(a.sha256)) return invalid();
      const id = `${a.path}:${a.sha256}`; if (seen.has(id)) return invalid(); seen.add(id);
    }
  }
  if (v.unattributedRecords !== unknown || sum(bytes) > Number(v.staticAssetPayloadBytes) || (v.droppedRecords === 0 && sum(bytes) !== v.staticAssetPayloadBytes)) return invalid();
  for (const [name,decoded] of [['meshWork','decoded_models'],['textureWork','decoded_images']]) {
    const w = exact(v[name!],['read_attempts',decoded!,'gpu_uploads','cache_hits']); if (!Object.values(w).every(uint)) return invalid();
  }
  const dynamic = exact(v.dynamicPayloadBytes,['meshInstances','primitiveInstances','materialBindings','selectedAnimationOutputs','controller']);
  if (!Object.values(dynamic).every(uint) || sum([Number(v.staticAssetPayloadBytes),...Object.values(dynamic) as number[]]) !== v.ownedResourcePayloadBytes) return invalid();
  if (utf8ByteLength(JSON.stringify(value)) > 524288) return invalid();
}

export function validatePlayerRendererSnapshotV2(value: unknown): asserts value is PlayerRendererSnapshotV2 {
  if (!value || typeof value !== 'object' || Array.isArray(value) || utf8ByteLength(JSON.stringify(value)) > 524288) return invalid();
  const { spriteWork, ...v } = value as Record<string, unknown>;
  if (v.format !== 'native-player-renderer-resources/2' || !uint(v.ownedResourcePayloadBytes)) return invalid();
  const dynamic = exact(v.dynamicPayloadBytes, ['meshInstances','primitiveInstances','materialBindings','selectedAnimationOutputs','controller','spriteInstances']);
  const { spriteInstances, ...legacyDynamic } = dynamic;
  const work = exact(spriteWork, ['bufferAllocations','bufferReleases','outputUploads','outputBytes']);
  if (!Object.values(work).every(uint) || !uint(spriteInstances)) return invalid();
  const allocated = Number(work.bufferAllocations), released = Number(work.bufferReleases), uploads = Number(work.outputUploads), uploaded = Number(work.outputBytes);
  if (allocated % 2 !== 0 || released % 2 !== 0 || released > allocated || uploads < allocated ||
      !uint((allocated - released) * 40) || spriteInstances !== (allocated - released) * 40 ||
      !uint(allocated * 40) || uploaded < allocated * 40 || !uint(uploads * 16) || uploaded < uploads * 16 ||
      !Array.isArray(v.unaccountedCategories) || v.unaccountedCategories.includes('sprite-instance-buffers')) return invalid();
  const updates = BigInt(uploads - allocated), extraBytes = BigInt(uploaded) - BigInt(allocated) * BigInt(40);
  if (extraBytes < updates * BigInt(16) || extraBytes > updates * BigInt(64) || (extraBytes - updates * BigInt(16)) % BigInt(48) !== BigInt(0)) return invalid();
  validatePlayerRendererSnapshot({ ...v, format: 'native-player-renderer-resources/1', dynamicPayloadBytes: legacyDynamic,
    ownedResourcePayloadBytes: v.ownedResourcePayloadBytes - spriteInstances,
    unaccountedCategories: ['sprite-instance-buffers', ...v.unaccountedCategories] });
}

export function validatePlayerRendererSnapshotV3(value: unknown): asserts value is PlayerRendererSnapshotV3 {
  if (!value || typeof value !== 'object' || Array.isArray(value) || utf8ByteLength(JSON.stringify(value)) > 524288) return invalid();
  const { frameTargets, frameTargetPayloadBytes, observedResourceAndTargetPayloadBytes, frameTargetScope, ...v } = value as Record<string, unknown>;
  if (v.format !== 'native-player-renderer-resources/3' || !uint(frameTargetPayloadBytes) || !uint(observedResourceAndTargetPayloadBytes) ||
      !Array.isArray(frameTargets) || frameTargets.length !== 3 ||
      frameTargetScope !== 'Three persistent renderer-owned textures at observation; logical texel payload, not physical VRAM. Shadow allocation is counted even when disabled. The resource budget and its aggregate remain separate; excludes swapchain/compositor and transient offscreen/capture targets and staging.') return invalid();
  const roles = ['multisample-color','multisample-depth','shadow-depth'];
  const colorBytes: Record<string, number> = { Rgba8Unorm: 4, Rgba8UnormSrgb: 4, Bgra8Unorm: 4, Bgra8UnormSrgb: 4, Rgb10a2Unorm: 4, Rgba16Float: 8 };
  const dimension = (n: unknown): n is number => uint(n) && n > 0 && n <= 4294967295;
  let total = BigInt(0);
  for (const [index, item] of frameTargets.entries()) {
    const r = exact(item, ['role','width','height','layers','mipLevels','samples','format','bytesPerTexel','payloadBytes']);
    if (r.role !== roles[index] || !dimension(r.width) || !dimension(r.height) || r.layers !== 1 || r.mipLevels !== 1 ||
        r.samples !== (index === 2 ? 1 : 4) || typeof r.format !== 'string' || !uint(r.bytesPerTexel) || !uint(r.payloadBytes) ||
        (index === 0 ? !Object.hasOwn(colorBytes, r.format) || r.bytesPerTexel !== colorBytes[r.format] : r.format !== 'Depth32Float' || r.bytesPerTexel !== 4) ||
        (index === 1 && (r.width !== frameTargets[0].width || r.height !== frameTargets[0].height)) ||
        (index === 2 && r.width !== r.height)) return invalid();
    const bytes = BigInt(r.width) * BigInt(r.height) * BigInt(r.samples as number) * BigInt(r.bytesPerTexel);
    if (bytes !== BigInt(r.payloadBytes)) return invalid();
    total += bytes;
  }
  if (total !== BigInt(frameTargetPayloadBytes) || !uint(v.ownedResourcePayloadBytes) ||
      total + BigInt(v.ownedResourcePayloadBytes) !== BigInt(observedResourceAndTargetPayloadBytes)) return invalid();
  const extras = ['surface-swapchain-and-compositor','transient-offscreen-capture-targets-and-staging'];
  const exclusions = v.unaccountedCategories;
  if (!Array.isArray(exclusions) || exclusions.includes('frame-targets') ||
      extras.some(key => exclusions.filter(v => v === key).length !== 1)) return invalid();
  validatePlayerRendererSnapshotV2({ ...v, format: 'native-player-renderer-resources/2',
    unaccountedCategories: [...exclusions.filter(k => !extras.includes(k)), 'frame-targets'] });
}
