import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';
import type { PlayerUploadSnapshot } from './native-player-uploads.ts';

export type PlayerStaticUploadEvent = {
  operation: 'texture-write' | 'buffer-initialize';
  category: 'static-texture' | 'static-mesh-texture' | 'static-mesh-vertices' | 'static-mesh-material-settings';
  payloadBytes: number;
  resource: { path: string | null; contentSha256: string | null; unavailable: 'RESOURCE_PATH_UNAVAILABLE' | 'RESOURCE_CONTENT_HASH_UNAVAILABLE' | null };
  texture: { width: number; height: number; mipLevel: number; colorSpace: 'linear' | 'srgb' } | null;
  attribution: 'RESOURCE_CALL_NOT_UNIQUE_SCENE_REFERRER';
};
export type PlayerStaticUploadSnapshot = {
  format: 'native-player-static-upload-events/1'; events: PlayerStaticUploadEvent[];
  context: PlayerUploadSnapshot['context']; contextAppliesTo: 'all-events-in-this-attempt';
  contextMeaning: 'COMMITTED_PRESENTATION_NOT_RESOURCE_IMPORT_TIME_OR_CAUSAL_REFERRER';
  complete: boolean; droppedEvents: number; unavailableResourceEvents: number;
  maxEvents: 256; maxReturnedBytes: 524288; timing: 'CPU_API_CALLS_NOT_GPU_COMPLETION';
  outcome: 'PRESENTED_OR_OFFSCREEN_RENDERED' | 'DEFERRED' | 'FAILED'; error: string | null; errorTruncated: boolean;
  unaccountedCategories: string[]; qualification: 'NOT_EVALUATED';
};
const failure = () => new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid static resource upload observation.');
const invalid = (): never => { throw failure(); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const semantic = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) <= 4096 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
function scalarCount(value: string, limit: number): number {
  let count = 0;
  for (const ch of value) {
    const point = ch.codePointAt(0)!;
    if ((point >= 0xd800 && point <= 0xdfff) || ++count > limit) return invalid();
  }
  return count;
}
function path(value: unknown, maxBytes = 524288): value is string {
  if (typeof value !== 'string' || !value || utf8ByteLength(value) > maxBytes || /[\\:\p{Cc}\p{Cs}]/u.test(value) || value.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/u.test(p))) return false;
  return true;
}
const exclusions = ['sprite-instance-and-affine','mesh-instance-and-dynamic-material','controller-and-dynamic-geometry','internal-default-resources','ui-raster-and-other-uploads'];

/** Detached data admission. Resource paths/hashes are claims, not current-file proof. */
export function validatePlayerStaticUploadSnapshot(value: unknown): asserts value is PlayerStaticUploadSnapshot {
  assertJsonReturnBudget(value, 524288, { exceeded: failure, invalid: failure });
  const v = exact(value, ['format','events','context','contextAppliesTo','contextMeaning','complete','droppedEvents','unavailableResourceEvents','maxEvents','maxReturnedBytes','timing','outcome','error','errorTruncated','unaccountedCategories','qualification']);
  if (v.format !== 'native-player-static-upload-events/1' || v.contextAppliesTo !== 'all-events-in-this-attempt' || v.contextMeaning !== 'COMMITTED_PRESENTATION_NOT_RESOURCE_IMPORT_TIME_OR_CAUSAL_REFERRER' ||
      v.timing !== 'CPU_API_CALLS_NOT_GPU_COMPLETION' || v.maxEvents !== 256 || v.maxReturnedBytes !== 524288 || v.qualification !== 'NOT_EVALUATED' ||
      JSON.stringify(v.unaccountedCategories) !== JSON.stringify(exclusions) || !Array.isArray(v.events) || v.events.length > 256 ||
      !uint(v.droppedEvents) || !uint(v.unavailableResourceEvents) || v.complete !== (v.droppedEvents === 0) ||
      !['PRESENTED_OR_OFFSCREEN_RENDERED','DEFERRED','FAILED'].includes(v.outcome as string) || typeof v.errorTruncated !== 'boolean') return invalid();
  if (v.outcome === 'FAILED') {
    if (typeof v.error !== 'string' || (scalarCount(v.error, 1024) !== 1024 && v.errorTruncated)) return invalid();
  } else if (v.error !== null || v.errorTruncated) return invalid();
  const c = exact(v.context, ['source','sourceTick','sourceSession','sourceGeneration','deviceGeneration','renderAttempt']);
  if (!uint(c.deviceGeneration) || c.deviceGeneration < 1 || !uint(c.renderAttempt) || c.renderAttempt < 1 ||
      (c.sourceTick !== null && !uint(c.sourceTick)) || (c.sourceGeneration !== null && !uint(c.sourceGeneration)) ||
      (c.sourceSession !== null && (!semantic(c.sourceSession) || !c.sourceSession.startsWith('session:')))) return invalid();
  if (c.source && typeof c.source === 'object' && 'format' in c.source) {
    const s = exact(c.source, ['format','selection','sceneId','path','sourceSha256','sourceRevision']);
    if (s.format !== 'native-scene-source-address/1' || (s.selection !== null && !semantic(s.selection)) || !semantic(s.sceneId) || !path(s.path) ||
        !hash(s.sourceSha256) || !hash(s.sourceRevision) || c.sourceTick === null || c.sourceSession === null || c.sourceGeneration === null) return invalid();
  } else {
    const s = exact(c.source, ['unavailable']);
    if (typeof s.unavailable !== 'string' || !/^[A-Z0-9_]{1,128}$/u.test(s.unavailable)) return invalid();
  }
  let unavailable = 0;
  for (const raw of v.events) {
    const e = exact(raw, ['operation','category','payloadBytes','resource','texture','attribution']);
    if (!uint(e.payloadBytes) || e.payloadBytes === 0 || e.attribution !== 'RESOURCE_CALL_NOT_UNIQUE_SCENE_REFERRER') return invalid();
    const r = exact(e.resource, ['path','contentSha256','unavailable']);
    if (r.unavailable === null) {
      if (!path(r.path, 4096) || !hash(r.contentSha256)) return invalid();
    } else if (r.unavailable === 'RESOURCE_PATH_UNAVAILABLE') {
      if (r.path !== null || r.contentSha256 !== null) return invalid();
      unavailable++;
    } else if (r.unavailable === 'RESOURCE_CONTENT_HASH_UNAVAILABLE') {
      if (!path(r.path, 4096) || r.contentSha256 !== null) return invalid();
      unavailable++;
    } else return invalid();
    if (e.category === 'static-texture' || e.category === 'static-mesh-texture') {
      const t = exact(e.texture, ['width','height','mipLevel','colorSpace']);
      if (e.operation !== 'texture-write' || !uint(t.width) || t.width < 1 || t.width > 0xffffffff || !uint(t.height) || t.height < 1 || t.height > 0xffffffff ||
          !uint(t.mipLevel) || t.mipLevel > 31 || (e.category === 'static-texture' && t.mipLevel !== 0) ||
          !['linear','srgb'].includes(t.colorSpace as string) || !uint(t.width * t.height * 4) || e.payloadBytes !== t.width * t.height * 4) return invalid();
    } else if (e.category === 'static-mesh-vertices') {
      if (e.operation !== 'buffer-initialize' || e.texture !== null || e.payloadBytes % 60 !== 0) return invalid();
    } else if (e.category === 'static-mesh-material-settings') {
      if (e.operation !== 'buffer-initialize' || e.texture !== null || e.payloadBytes !== 16) return invalid();
    } else return invalid();
  }
  if (v.unavailableResourceEvents !== unavailable) return invalid();
}
