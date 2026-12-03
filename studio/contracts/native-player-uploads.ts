import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';

export type PlayerUploadSource = { format: 'native-scene-source-address/1'; selection: string | null; sceneId: string; path: string; sourceSha256: string; sourceRevision: string } | { unavailable: string };
export type PlayerUploadEvent = {
  operation: 'buffer-initialize' | 'buffer-write'; category: 'sprite-instance' | 'sprite-affine'; payloadBytes: number;
  renderId: string | null; objectId: string | null; componentId: string | null;
  changedOutputFields: string[]; sourceDependencies: { componentType: 'render:sprite2d'; field: string }[]; unresolvedDependencies: string[];
  attribution: 'PARTIAL_OR_UNAVAILABLE' | 'KNOWN_DEPENDENCIES_NOT_CAUSAL_PROOF';
};
export type PlayerUploadSnapshot = {
  format: 'native-player-sprite-upload-events/1'; events: PlayerUploadEvent[];
  context: { source: PlayerUploadSource; sourceTick: number | null; sourceSession: string | null; sourceGeneration: number | null; deviceGeneration: number; renderAttempt: number };
  contextAppliesTo: 'all-events-in-this-attempt'; complete: boolean; droppedEvents: number; unattributedEvents: number;
  maxEvents: 256; maxReturnedBytes: 524288; timing: 'CPU_API_CALLS_NOT_GPU_COMPLETION';
  outcome: 'PRESENTED_OR_OFFSCREEN_RENDERED' | 'DEFERRED' | 'FAILED'; error: string | null;
  unaccountedCategories: string[]; qualification: 'NOT_EVALUATED';
};
const failure = () => new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid sprite upload observation.');
const invalid = (): never => { throw failure(); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const semantic = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) <= 4096 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const outputFields = ['position','size','layer','rotation','tint','pivot','uvOrigin','uvSize'];
const exclusions = ['static-textures-and-meshes','mesh-instances-and-materials','controllers-and-dynamic-geometry','other-uploads'];
function sourcePath(v: unknown): v is string {
  if (typeof v !== 'string' || !v || /[\\:]/u.test(v) || v.split('/').some(p => !p || p === '.' || p === '..')) return false;
  for (const character of v) { const point = character.codePointAt(0)!; if (point < 32 || point === 127 || (point >= 0xd800 && point <= 0xdfff)) return false; }
  return true;
}
/** Detached protocol admission only. Opening a source requires a fresh host hash check. */
export function validatePlayerUploadSnapshot(value: unknown): asserts value is PlayerUploadSnapshot {
  assertJsonReturnBudget(value, 524288, { exceeded: failure, invalid: failure });
  const v = exact(value, ['format','events','context','contextAppliesTo','complete','droppedEvents','unattributedEvents','maxEvents','maxReturnedBytes','timing','outcome','error','unaccountedCategories','qualification']);
  if (v.format !== 'native-player-sprite-upload-events/1' || v.contextAppliesTo !== 'all-events-in-this-attempt' || v.timing !== 'CPU_API_CALLS_NOT_GPU_COMPLETION' ||
      v.maxEvents !== 256 || v.maxReturnedBytes !== 524288 || v.qualification !== 'NOT_EVALUATED' || !same(v.unaccountedCategories, exclusions) ||
      !Array.isArray(v.events) || v.events.length > 256 || !uint(v.droppedEvents) || !uint(v.unattributedEvents) || v.complete !== (v.droppedEvents === 0) ||
      !['PRESENTED_OR_OFFSCREEN_RENDERED','DEFERRED','FAILED'].includes(v.outcome as string) ||
      (v.outcome === 'FAILED' ? typeof v.error !== 'string' : v.error !== null)) return invalid();
  const c = exact(v.context, ['source','sourceTick','sourceSession','sourceGeneration','deviceGeneration','renderAttempt']);
  if (!uint(c.deviceGeneration) || c.deviceGeneration < 1 || !uint(c.renderAttempt) || c.renderAttempt < 1 ||
      (c.sourceTick !== null && !uint(c.sourceTick)) || (c.sourceGeneration !== null && !uint(c.sourceGeneration)) ||
      (c.sourceSession !== null && (!semantic(c.sourceSession) || !c.sourceSession.startsWith('session:')))) return invalid();
  const available = !!c.source && typeof c.source === 'object' && 'format' in c.source;
  if (available) {
    const s = exact(c.source, ['format','selection','sceneId','path','sourceSha256','sourceRevision']);
    if (s.format !== 'native-scene-source-address/1' || (s.selection !== null && !semantic(s.selection)) || !semantic(s.sceneId) ||
        !hash(s.sourceSha256) || !hash(s.sourceRevision) || !sourcePath(s.path) ||
        c.sourceTick === null || c.sourceGeneration === null || c.sourceSession === null) return invalid();
  } else {
    const s = exact(c.source, ['unavailable']);
    if (typeof s.unavailable !== 'string' || !/^[A-Z0-9_]{1,128}$/u.test(s.unavailable)) return invalid();
  }
  let unattributed = 0;
  for (const item of v.events) {
    const e = exact(item, ['operation','category','payloadBytes','renderId','objectId','componentId','changedOutputFields','sourceDependencies','unresolvedDependencies','attribution']);
    if (!['buffer-initialize','buffer-write'].includes(e.operation as string) || !['sprite-instance','sprite-affine'].includes(e.category as string) ||
        e.payloadBytes !== (e.category === 'sprite-instance' ? 64 : 16) ||
        [e.renderId,e.objectId,e.componentId].some(id => id !== null && !semantic(id)) ||
        (e.renderId === null) !== (e.objectId === null) || (e.componentId !== null && e.objectId === null)) return invalid();
    const fields = e.changedOutputFields;
    if (!Array.isArray(fields) || !fields.length || fields.some(f => typeof f !== 'string') || new Set(fields).size !== fields.length ||
        (e.category === 'sprite-affine' ? !same(fields, ['basis']) : !same(fields, outputFields.filter(f => fields.includes(f)))) ||
        (e.category === 'sprite-instance' && e.operation === 'buffer-initialize' && !same(fields, outputFields))) return invalid();
    const dependencies: { componentType: string; field: string }[] = [];
    if (e.componentId !== null) for (const f of fields) {
      const names = ['size','layer','tint','pivot'].includes(f) ? [f] : ['uvOrigin','uvSize'].includes(f) ? ['atlasRegion','texture'] : [];
      for (const name of names) if (!dependencies.some(d => d.field === name)) dependencies.push({ componentType: 'render:sprite2d', field: name });
    }
    if (!Array.isArray(e.sourceDependencies) || e.sourceDependencies.length !== dependencies.length) return invalid();
    for (const [i, raw] of e.sourceDependencies.entries()) {
      const d = exact(raw, ['componentType','field']);
      if (d.componentType !== dependencies[i]!.componentType || d.field !== dependencies[i]!.field) return invalid();
    }
    if (!same(e.unresolvedDependencies, fields.some(f => ['position','rotation','basis'].includes(f)) ? ['world-transform-ancestors-constraints-and-attachments'] : [])) return invalid();
    const missing = e.componentId === null || !available;
    if (e.attribution !== (missing ? 'PARTIAL_OR_UNAVAILABLE' : 'KNOWN_DEPENDENCIES_NOT_CAUSAL_PROOF')) return invalid();
    if (missing) unattributed++;
  }
  if (v.unattributedEvents !== unattributed) return invalid();
}
