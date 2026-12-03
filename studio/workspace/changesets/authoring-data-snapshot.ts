import { createHash } from 'node:crypto';
import { ProjectError } from '../../contracts/project.ts';
import { MODEL_SOURCE_SAFETY_BYTES } from '../../model/model-recipe.ts';
import { ANIMATION_RESOURCE_SAFETY, validAnimationSnapshotVersion } from '../../contracts/animation-resource-safety.ts';
import type { SourceEntry } from './source-snapshot.ts';

/** Transport safety, not a target-device quality/residency budget. */
export const AUTHORING_DATA_SNAPSHOT_BUDGET = Object.freeze({ bytes: 512 * 1024 * 1024, files: 512 });
export type AuthoringDataFile = { limit: number; sha256?: string };
export const animationSnapshotDescriptor = /^models\/imports\/animation-[a-f0-9]{32}\/animation\.import\.json$/u;
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const fail = (path: string): never => { throw new ProjectError('CHANGESET_AUTHORING_DATA_INVALID', '版本化制作资源的归属、哈希或容量无效。', { path }); };
const semantic = (value: unknown): value is string => typeof value === 'string' && value.length <= 160 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value);
const safePath = (path: string) => !/[\\:]/u.test(path) && path.split('/').every(p => p && p !== '.' && p !== '..');
const hash = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);

export function registerAuthoringData(files: Map<string, SourceEntry>, target: Map<string, AuthoringDataFile>, path: string, limit: number, sha256?: string) {
  const entry = files.get(path), prior = target.get(path);
  if (!safePath(path) || !entry || entry.stats.size > limit || (sha256 !== undefined && !hash(sha256)) ||
      (prior && (prior.limit !== limit || prior.sha256 !== sha256))) fail(path);
  target.set(path, { limit, ...(sha256 ? { sha256 } : {}) });
  if (target.size > AUTHORING_DATA_SNAPSHOT_BUDGET.files) fail(path);
}

/** A published recipe's source hash gives transport a frozen identity. Full model
 * semantic admission remains owned by model create/edit/publish and compilation. */
export function registerPublishedModelData(files: Map<string, SourceEntry>, target: Map<string, AuthoringDataFile>, asset: Record<string, unknown>) {
  const source = asset.source as Record<string, unknown> | undefined;
  if (asset.status !== 'ready' || asset.kind !== 'mesh' || !source || source.type !== 'model-recipe' || source.schemaVersion !== '1.2.0') return;
  if (typeof source.path !== 'string' || !/^models\/.+\.model\.json$/u.test(source.path) || !semantic(source.modelId) || !hash(source.sourceHash)) fail('assets/asset-manifest.json');
  registerAuthoringData(files, target, source.path as string, MODEL_SOURCE_SAFETY_BYTES, source.sourceHash as string);
}

/** Snapshot2 owns its named files; unrelated JSON/scripts keep source limits. */
export function registerAnimationSnapshotData(files: Map<string, SourceEntry>, target: Map<string, AuthoringDataFile>, path: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(path);
  const v = value as Record<string, unknown>;
  if (!validAnimationSnapshotVersion(v)) return fail(path);
  if (v.schemaVersion !== '2.0.0') return; // Old snapshot capacity is unchanged.
  const base = path.slice(0, -'/animation.import.json'.length);
  if (v.kind !== 'animation-import-snapshot' || !semantic(v.importId) || !semantic(v.animationId) ||
      base !== `models/imports/animation-${digest(v.importId).slice(0, 32)}` || !Array.isArray(v.dependencies) || v.dependencies.length > 256) return fail(path);
  let total = files.get(path)?.stats.size ?? 0;
  const seen = new Set<string>();
  const add = (value: unknown, expected: string, limit: number) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(expected);
    const row = value as Record<string, unknown>;
    if (seen.has(expected) || row.path !== expected || !hash(row.sha256) || typeof row.bytes !== 'number' || !Number.isSafeInteger(row.bytes) || row.bytes !== files.get(expected)?.stats.size) return fail(expected);
    seen.add(expected);
    total += row.bytes;
    if (total > ANIMATION_RESOURCE_SAFETY.snapshotBytes) fail(path);
    registerAuthoringData(files, target, expected, limit, row.sha256);
  };
  add(v.source, `${base}/source.glb`, 128 * 1024 * 1024);
  add(v.mapping, `${base}/identities.json`, ANIMATION_RESOURCE_SAFETY.identityBytes);
  add(v.animation, `${base}/source.animation-source.json`, ANIMATION_RESOURCE_SAFETY.sourceBytes);
  for (const value of v.dependencies) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(path);
    const row = value as Record<string, unknown>;
    if (typeof row.sourcePath !== 'string' || !safePath(row.sourcePath)) return fail(path);
    add(row, `${base}/dependencies/${digest(row.sourcePath)}`, 128 * 1024 * 1024);
  }
  const live = `animations/${digest(v.importId)}.animation.json`;
  if (files.has(live)) registerAuthoringData(files, target, live, ANIMATION_RESOURCE_SAFETY.sourceBytes);
}
