import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../../compiler/resource-path.ts';
import { ProjectError } from '../../contracts/project.ts';
import type { ChangeSetProposalInput, StudioChangeSet } from '../../contracts/commands/changesets.ts';
import type { PreviewProcessProfile } from '../../runtime-host/adapters/preview-process.ts';
import { type AssetHistoryUpgrade, assetHistoryUpgradeBase, inspectChangeSetAssetSourceAsync, isHistoryByteUpgrade } from './asset-source-snapshot.ts';
import { assertChangeSetProposalBudget } from './proposal-admission.ts';
import type { ChangeSetPreviewInput, ChangeSetApprovalInput, ChangeSetFileReviewWorkerInput } from './preview-protocol.ts';

type CapacityInput = ChangeSetPreviewInput | (Omit<ChangeSetApprovalInput, 'kind'> & { kind: string }) |
  (Omit<ChangeSetFileReviewWorkerInput, 'kind'> & { kind: string });
const threshold = 4 * 1024 * 1024;
const sourceLimit = 128 * 1024 * 1024;
const recordLimit = 68 * 1024 * 1024;
const fail = (path: string): never => { throw new ProjectError('CHANGESET_PREVIEW_SOURCE_CHANGED', 'Authoring capacity requires the selected, unchanged bounded source.', { path }); };

/** Stream exact bytes without retaining a large GLB or private transaction body
 * in the UI/compute coordinator. Every open is bounded and identity checked. */
async function read(root: string, path: string, limit: number, keep: number, signal?: AbortSignal) {
  signal?.throwIfAborted();
  assertModelTransactionPaths(root, [path]);
  const before = await lstat(join(root, path));
  if (!before.isFile() || before.size < 1 || before.size > limit) return fail(path);
  const file = await open(join(root, path), 'r');
  const same = (stat: typeof before) => stat.isFile() && stat.dev === before.dev && stat.ino === before.ino && stat.size === before.size && stat.mtimeMs === before.mtimeMs;
  const digest = createHash('sha256'), scratch = Buffer.allocUnsafe(64 * 1024), chunks: Buffer[] = [];
  let count = 0;
  try {
    if (!same(await file.stat())) return fail(path);
    for (;;) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(scratch, 0, Math.min(scratch.length, limit - count + 1), null);
      if (!bytesRead) break;
      if (count + bytesRead > limit) return fail(path);
      digest.update(scratch.subarray(0, bytesRead));
      if (count < keep) chunks.push(Buffer.from(scratch.subarray(0, Math.min(bytesRead, keep - count))));
      count += bytesRead;
    }
    if (count !== before.size || !same(await file.stat())) return fail(path);
    assertModelTransactionPaths(root, [path]);
    if (!same(await lstat(join(root, path)))) return fail(path);
    return { bytes: Buffer.concat(chunks), size: count, hash: digest.digest('hex') };
  } finally { await file.close(); }
}

async function proposal(input: CapacityInput, signal?: AbortSignal): Promise<ChangeSetProposalInput | undefined> {
  if (input.kind === 'changeset-preview') return (input as ChangeSetPreviewInput).proposal;
  const id = 'changeId' in input ? input.changeId : 'review' in input ? input.review.id : undefined;
  const expected = 'expectedProposalHash' in input ? input.expectedProposalHash : 'review' in input ? input.review.proposalHash : undefined;
  if (typeof id !== 'string' || !/^changeset:[0-9a-f-]+$/u.test(id)) return;
  const path = `.aigame/local/changes/${id.replace(':', '_')}.json`;
  // Installed versioned data is inspected first, so applied records with private
  // bodies never need loading here. Awaiting-approval metadata remains bounded.
  if (!existsSync(join(input.projectRoot, path))) return;
  const stat = await lstat(join(input.projectRoot, path));
  if (stat.size > recordLimit) return;
  const value = JSON.parse((await read(input.projectRoot, path, recordLimit, recordLimit, signal)).bytes.toString('utf8')) as StudioChangeSet;
  if (value.id !== id || value.proposalHash !== expected || value.status !== 'awaitingApproval') return;
  return value;
}

/** Only the trusted host selects a fixed process profile. A task's deadline,
 * project budget or command name alone never increases process capacity. Full
 * semantic import/compiler admission still runs in the disposable worker. */
export async function selectChangeSetPreviewProfile(input: CapacityInput, signal?: AbortSignal): Promise<PreviewProcessProfile> {
  signal?.throwIfAborted();
  let installed: PreviewProcessProfile;
  try {
    installed = await selectInstalledAuthoringProfile(input.projectRoot, signal);
  } catch (error) {
    if (!(error instanceof ProjectError) ||
        (error.code !== 'CHANGESET_ASSET_METADATA_INVALID' && error.code !== 'CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED')) throw error;
    const upgrade = await proposal(input, signal);
    if (!upgrade) throw error;
    assertChangeSetProposalBudget(upgrade);
    const base = assetHistoryUpgradeBase(upgrade.operations);
    if (!base) throw error;
    if (error.code === 'CHANGESET_ASSET_BYTE_BUDGET_EXCEEDED' &&
        !isHistoryByteUpgrade(base)) throw error;
    installed = await selectInstalledAuthoringProfile(input.projectRoot, signal, base);
  }
  if (installed !== 'ordinary/1') return installed;
  const value = await proposal(input, signal);
  if (!value) return 'ordinary/1';
  assertChangeSetProposalBudget(value);
  for (const operation of value.operations) {
    if (!['animation.import.create', 'animation.import.reimport'].includes(operation.command)) continue;
    const path = operation.input?.sourcePath, expected = operation.input?.expectedSourceHash;
    if (typeof path !== 'string' || path.length > 1024 || !path.endsWith('.glb') || typeof expected !== 'string' || !/^[a-f0-9]{64}$/u.test(expected)) continue;
    if (path.startsWith('.aigame/') && !path.startsWith('.aigame/local/asset-candidates/')) return fail(path);
    assertModelTransactionPaths(input.projectRoot, [path]);
    if (!existsSync(join(input.projectRoot, path))) continue;
    const stat = await lstat(join(input.projectRoot, path));
    if (stat.size <= threshold) continue;
    const source = await read(input.projectRoot, path, sourceLimit, 12, signal);
    if (source.hash !== expected || source.bytes.toString('ascii', 0, 4) !== 'glTF' || source.bytes.readUInt32LE(4) !== 2 || source.bytes.readUInt32LE(8) !== source.size) return fail(path);
    return 'large-animation-authoring/1';
  }
  return 'ordinary/1';
}

export async function selectInstalledAuthoringProfile(root: string, signal?: AbortSignal, upgradeBase?: AssetHistoryUpgrade): Promise<PreviewProcessProfile> {
  signal?.throwIfAborted();
  if (existsSync(join(root, 'models/imports')) || existsSync(join(root, 'assets/asset-manifest.json'))) {
    const inventory = await inspectChangeSetAssetSourceAsync(root, signal, upgradeBase);
    if (inventory.authoringBytes > threshold) return 'large-animation-authoring/1';
  }
  return 'ordinary/1';
}

/** Initial UI inspection may not yet know a source hash. Pin the exact selected
 * file here and pass that hash to the existing importer; no other source is read. */
export async function admitAnimationInspection(root: string, source: Record<string, unknown>, signal?: AbortSignal) {
  const path = source.sourcePath;
  let pinned = source;
  if (typeof path === 'string' && path.length <= 1024 && path.endsWith('.glb')) {
    if (path.startsWith('.aigame/') && !path.startsWith('.aigame/local/asset-candidates/')) return fail(path);
    assertModelTransactionPaths(root, [path]);
    if (existsSync(join(root, path))) {
      const stat = await lstat(join(root, path));
      if (stat.size > threshold) {
        const selected = await read(root, path, sourceLimit, 12, signal);
        if ((source.expectedSourceHash !== undefined && source.expectedSourceHash !== selected.hash) ||
            selected.bytes.toString('ascii', 0, 4) !== 'glTF' || selected.bytes.readUInt32LE(4) !== 2 || selected.bytes.readUInt32LE(8) !== selected.size) return fail(path);
        pinned = { ...source, expectedSourceHash: selected.hash };
        return { profile: 'large-animation-authoring/1' as const, source: pinned };
      }
    }
  }
  const profile = await selectInstalledAuthoringProfile(root, signal);
  return { profile, source: pinned };
}
