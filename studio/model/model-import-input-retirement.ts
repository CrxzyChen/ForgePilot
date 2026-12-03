import type { FileState } from '../contracts/project-transaction.ts';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
import ts from 'typescript';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { NATIVE_RESOURCE_LIMITS } from '../compiler/native-resource-catalog.ts';
import { captureChangeSetAssetSource } from '../workspace/changesets/asset-source-snapshot.ts';
import { CHANGESET_SOURCE_BUDGET } from '../workspace/changesets/source-snapshot.ts';

import { resolveGltfSource } from './model-gltf-source.ts';
import { readGlbContainer } from './model-glb-container.ts';
import { modelImportSettings } from './model-import-settings.ts';
import { readImportCopyOrigin } from './model-import-origin.ts';
import { planModelInputOriginArchive } from './model-input-origins.ts';

export type ImportInputRetirementInput = {
  importId: string;
  expectedDescriptorHash: string;
  inputs: Array<{ assetId: string; expectedHash: string }>;
};
const hash = (bytes: Uint8Array | string) =>
  createHash('sha256').update(bytes).digest('hex');
const sha = /^[a-f0-9]{64}$/u;
const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
const pointer = (part: string) =>
  part.replaceAll('~', '~0').replaceAll('/', '~1');
function fail(message: string, path = '/retire-inputs'): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_INPUT_RETIREMENT_INVALID',
    path,
    message,
  );
}
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return (
    keys.length === Object.keys(y).length &&
    keys.every((k) => Object.hasOwn(y, k) && same(x[k], y[k]))
  );
}
function json(bytes: Buffer, path: string) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return fail('Corrupt author JSON; input retirement refused.', path);
  }
}

/** Read-only model-domain plan. The ordinary ChangeSet must retain the returned
 * complete-source fingerprint, run full candidate admission and own commit/undo. */
export function planImportInputRetirement(
  root: string,
  input: ImportInputRetirementInput,
) {
  if (
    !input ||
    Object.keys(input).sort().join('|') !==
      'expectedDescriptorHash|importId|inputs' ||
    typeof input.importId !== 'string' ||
    input.importId.length > 4096 ||
    !semantic.test(input.importId) ||
    typeof input.expectedDescriptorHash !== 'string' ||
    !sha.test(input.expectedDescriptorHash) ||
    !Array.isArray(input.inputs) ||
    !input.inputs.length ||
    input.inputs.length > 256
  )
    fail('Invalid explicit retirement selection.');
  const selectedIds = new Set<string>();
  for (const row of input.inputs) {
    if (
      !row ||
      Object.keys(row).sort().join('|') !== 'assetId|expectedHash' ||
      typeof row.assetId !== 'string' ||
      !semantic.test(row.assetId) ||
      row.assetId.length > 4096 ||
      typeof row.expectedHash !== 'string' ||
      !sha.test(row.expectedHash) ||
      selectedIds.has(row.assetId)
    )
      fail('Duplicate or invalid selected input.');
    selectedIds.add(row.assetId);
  }
  const snapshot = captureChangeSetAssetSource(root);
  const guards = new Map<string, FileState>();
  const state = (path: string, bytes: Buffer | null): FileState => ({
    path,
    content: bytes === null ? null : bytes.toString('base64'),
    encoding: 'base64',
  });
  const read = (
    path: string,
    maximum = 2 * 1024 * 1024,
    guard = true,
  ): Buffer | null => {
    assertModelTransactionPaths(root, [path]);
    const bytes = snapshot.hashes.has(path)
      ? snapshot.readSelected([path]).get(path)!
      : null;
    if (
      bytes &&
      (bytes.length > maximum || hash(bytes) !== snapshot.hashes.get(path))
    )
      fail('Source byte budget or captured identity mismatch.', path);
    if (guard) guards.set(path, state(path, bytes));
    return bytes;
  };
  const required = (path: string, maximum = 2 * 1024 * 1024) => {
    const bytes = read(path, maximum);
    if (!bytes) return fail('Missing retirement dependency.', path);
    return bytes;
  };
  const base = `models/imports/${hash(input.importId)}`;
  const descriptorPath = `${base}/model.import.json`;
  const descriptorBytes = required(descriptorPath);
  if (hash(descriptorBytes) !== input.expectedDescriptorHash)
    fail('Descriptor changed before retirement.');
  const descriptor = json(descriptorBytes, descriptorPath);
  if (
    !descriptor ||
    descriptor.schemaVersion !== '1.0.0' ||
    descriptor.kind !== 'imported-mesh' ||
    !['forgepilot-gltf/1', 'forgepilot-gltf/2'].includes(
      descriptor.importerVersion,
    ) ||
    descriptor.importId !== input.importId ||
    !semantic.test(descriptor.modelId) ||
    !semantic.test(descriptor.resourceId) ||
    descriptor.units !== 'meters' ||
    descriptor.coordinateSystem !== 'right-handed-y-up' ||
    descriptor.mappingPath !== `${base}/identities.json` ||
    descriptor.overridesPath !== `${base}/overrides.json` ||
    typeof descriptor.sourcePath !== 'string' ||
    !descriptor.sourcePath.endsWith('.glb') ||
    !Array.isArray(descriptor.sources) ||
    !descriptor.sources.length ||
    descriptor.sources.length > 256
  )
    fail('Unsupported or invalid owned import descriptor.');
  const settings = modelImportSettings(
    descriptor.sourcePath,
    descriptor.settings ?? {},
  );
  if (
    descriptor.settings !== undefined &&
    settings.settingsHash !== descriptor.settingsHash
  )
    fail('Import settings identity mismatch.');
  readImportCopyOrigin(descriptor.origin, input.importId);
  const mappingBytes = required(descriptor.mappingPath),
    overlayBytes = required(descriptor.overridesPath);
  if (
    hash(mappingBytes) !== descriptor.mappingHash ||
    hash(overlayBytes) !== descriptor.overridesHash
  )
    fail('Import mapping or overlay identity mismatch.');
  const mapping = json(mappingBytes, descriptor.mappingPath),
    overlay = json(overlayBytes, descriptor.overridesPath);
  if (
    mapping.importId !== input.importId ||
    overlay.importId !== input.importId ||
    !Array.isArray(overlay.operations)
  )
    fail('Invalid mapping or overlay owner.');
  const owned = new Map<string, Buffer>();
  const ownedPaths = new Set<string>();
  let ownedBytes = 0;
  for (const row of descriptor.sources) {
    if (
      !row ||
      typeof row.path !== 'string' ||
      row.projectPath !== `${base}/source/${row.path}` ||
      owned.has(row.path) ||
      !sha.test(row.sha256) ||
      !Number.isSafeInteger(row.bytes) ||
      row.bytes <= 0
    )
      fail('Invalid owned source identity.');
    const bytes = required(
      row.projectPath,
      Math.min(
        NATIVE_RESOURCE_LIMITS.fileBytes,
        128 * 1024 * 1024 - ownedBytes,
      ),
    );
    if (bytes.length !== row.bytes || hash(bytes) !== row.sha256)
      fail('Owned source integrity mismatch.');
    ownedBytes += bytes.length;
    owned.set(row.path, bytes);
    ownedPaths.add(row.projectPath);
  }
  const resolved = resolveGltfSource(descriptor.sourcePath, owned);
  if (
    resolved.sourceHash !== descriptor.sourceHash ||
    resolved.snapshotHash !== descriptor.snapshotHash ||
    resolved.snapshot.length !== owned.size
  )
    fail('Owned source closure or snapshot identity mismatch.');
  if (
    !Array.isArray(overlay.images ?? []) ||
    descriptor.sources.length + (overlay.images?.length ?? 0) > 256
  )
    fail('Owned image closure exceeds its existing file budget.');
  for (const image of overlay.images ?? []) {
    if (
      !image ||
      typeof image.projectPath !== 'string' ||
      !image.projectPath.startsWith(`${base}/textures/`) ||
      !sha.test(image.sha256) ||
      !Number.isSafeInteger(image.bytes) ||
      image.bytes <= 0
    )
      fail('Invalid owned image metadata.');
    const bytes = required(
      image.projectPath,
      Math.min(
        NATIVE_RESOURCE_LIMITS.fileBytes,
        128 * 1024 * 1024 - ownedBytes,
      ),
    );
    if (bytes.length !== image.bytes || hash(bytes) !== image.sha256)
      fail('Owned image integrity mismatch.');
    if (!ownedPaths.has(image.projectPath)) ownedBytes += bytes.length;
    ownedPaths.add(image.projectPath);
  }
  const manifestPath = 'assets/asset-manifest.json';
  const manifest = json(required(manifestPath, 1024 * 1024), manifestPath);
  if (
    !manifest ||
    manifest.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.length > 50000 ||
    manifest.assets.some(
      (asset: unknown) =>
        !asset || typeof asset !== 'object' || Array.isArray(asset),
    ) ||
    new Set(manifest.assets.map((asset: Record<string, unknown>) => asset.id))
      .size !== manifest.assets.length
  )
    fail('Invalid author asset manifest.');
  const selected = input.inputs.map((selection) => {
    const matches = manifest.assets.filter(
      (asset: Record<string, unknown>) => asset?.id === selection.assetId,
    );
    if (matches.length !== 1)
      return fail('Selected input registration is missing or ambiguous.');
    const asset = matches[0];
    if (
      asset.kind !== 'binary' ||
      asset.status !== 'ready' ||
      asset.mime !== 'model/gltf-binary' ||
      typeof asset.path !== 'string' ||
      !asset.path.startsWith('assets/') ||
      !asset.path.endsWith('.glb') ||
      asset.sha256 !== selection.expectedHash ||
      !Number.isSafeInteger(asset.bytes) ||
      asset.bytes <= 0 ||
      ownedPaths.has(asset.path) ||
      manifest.assets.filter(
        (a: Record<string, unknown>) => a.path === asset.path,
      ).length !== 1
    )
      return fail('Only an unambiguous original ready binary GLB can retire.');
    const canonical = owned.get(asset.path);
    const bytes = required(asset.path, NATIVE_RESOURCE_LIMITS.fileBytes);
    if (
      !canonical ||
      bytes.length !== asset.bytes ||
      hash(bytes) !== selection.expectedHash ||
      !bytes.equals(canonical)
    )
      return fail(
        'Original input does not exactly match the complete owned source.',
      );
    readGlbContainer(bytes);
    return asset as Record<string, unknown> & {
      id: string;
      path: string;
      bytes: number;
      sha256: string;
    };
  });
  if (new Set(selected.map((a) => a.path)).size !== selected.length)
    fail('Duplicate selected input path.');
  const removedPaths = new Set(selected.map((a) => a.path));
  // Allow only explained string leaves, never an entire descriptor/metadata file.
  const allowed = new Map<string, Map<string, string>>();
  const allow = (file: string, at: string, value: string) => {
    const map = allowed.get(file) ?? new Map<string, string>();
    map.set(at, value);
    allowed.set(file, map);
  };
  allow(descriptorPath, '/sourcePath', descriptor.sourcePath);
  descriptor.sources.forEach(
    (row: { path: string; projectPath: string }, i: number) => {
      allow(descriptorPath, `/sources/${i}/path`, row.path);
      allow(descriptorPath, `/sources/${i}/projectPath`, row.projectPath);
    },
  );
  const dependencyLeaves = (file: string, prefix: string, rows: unknown) => {
    if (!same(rows, resolved.snapshot))
      fail(
        'Historical dependency report differs from the owned snapshot.',
        file,
      );
    resolved.snapshot.forEach((row, i) =>
      allow(file, `${prefix}/${i}/path`, row.path),
    );
  };
  dependencyLeaves(
    descriptorPath,
    '/compatibilityReport/dependencies',
    descriptor.compatibilityReport?.dependencies,
  );
  // Existing published metadata pins the descriptor, not the original input file.
  for (const asset of manifest.assets) {
    if (
      asset.source?.type !== 'imported-mesh' ||
      asset.source.path !== descriptorPath
    )
      continue;
    if (
      asset.kind !== 'mesh' ||
      asset.status !== 'ready' ||
      asset.source.sourceHash !== input.expectedDescriptorHash ||
      asset.source.modelId !== descriptor.modelId
    )
      fail('Derived publication identity is stale or ambiguous.');
    for (const [field, shaField] of [
      ['importSettings', 'importSettingsSha256'],
      ['provenance', 'provenanceSha256'],
    ]) {
      if (typeof asset[field] !== 'string')
        fail('Missing published source metadata.');
      const bytes = required(asset[field]);
      if (hash(bytes) !== asset[shaField])
        fail('Published source metadata hash mismatch.');
      const value = json(bytes, asset[field]);
      if (
        value.resourceId !== asset.id ||
        value.sourcePath !== descriptorPath ||
        value.sourceHash !== input.expectedDescriptorHash ||
        value.artifactHash !== asset.sha256
      )
        fail('Published source metadata ownership mismatch.');
      if (field === 'importSettings')
        dependencyLeaves(
          asset[field],
          '/compatibilityReport/dependencies',
          value.compatibilityReport?.dependencies,
        );
      else
        dependencyLeaves(
          asset[field],
          '/sourceDependencies',
          value.sourceDependencies,
        );
    }
  }
  const extraMetadata = new Map<string, string[]>();
  const metadataCandidates = [...snapshot.hashes.keys()].filter(
    (p) => p.startsWith('assets/import-settings/') && p.endsWith('.json'),
  );
  for (const path of metadataCandidates) {
    const value = json(required(path), path);
    const asset = selected.find((a) => a.id === value?.assetId);
    if (
      !asset ||
      !asset.importSettings ||
      typeof asset.importSettings !== 'object' ||
      Array.isArray(asset.importSettings)
    )
      continue;
    if (
      !same(value, {
        schemaVersion: '1.0.0',
        assetId: asset.id,
        ...asset.importSettings,
      })
    )
      fail('Ambiguous historical input-settings reference.', path);
    extraMetadata.set(asset.id, [...(extraMetadata.get(asset.id) ?? []), path]);
    allow(path, '/assetId', asset.id);
  }
  const originPlan = planModelInputOriginArchive(
    manifest.inputOrigins,
    selected,
    (path, limit) => read(path, limit),
    extraMetadata,
  );
  for (const receipt of originPlan.receipts) {
    const path = `assets/import-origins/${receipt.contentHash}.json`;
    if (!snapshot.hashes.has(path)) continue;
    // Archive append validation checks the prior receipt. Its old asset ID/path
    // leaves are historical; unknown nested references still fail the scan.
    const prior = json(required(path, 1024 * 1024), path);
    prior.assets.forEach(
      (row: { asset: { id: string; path: string } }, i: number) => {
        allow(path, `/assets/${i}/asset/id`, row.asset.id);
        allow(path, `/assets/${i}/asset/path`, row.asset.path);
      },
    );
  }
  const nextManifest = {
    ...manifest,
    assets: manifest.assets.filter(
      (a: Record<string, unknown>) => !selectedIds.has(String(a.id)),
    ),
    inputOrigins: originPlan.inputOrigins,
  };
  const manifestBytes = Buffer.from(
    JSON.stringify(nextManifest, null, 2) + '\n',
  );
  if (manifestBytes.length > 1024 * 1024)
    fail('Author asset manifest exceeds its existing metadata budget.');
  const needles = selected.flatMap((a) => [
    a.id,
    a.path,
    a.path.slice(a.path.lastIndexOf('/') + 1),
  ]);
  const matches = (value: string) =>
    needles.some((n) =>
      value
        .normalize('NFC')
        .toLowerCase()
        .includes(n.normalize('NFC').toLowerCase()),
    );
  let scannedNodes = 0,
    scannedTextBytes = 0;
  const inspectJson = (file: string, value: unknown) => {
    const pending = [{ value, at: '', depth: 0 }];
    while (pending.length) {
      const item = pending.pop()!;
      if (++scannedNodes > 4_000_000 || item.depth > 128)
        fail('Reference scan budget exceeded.');
      if (typeof item.value === 'string') {
        if (
          matches(item.value) &&
          allowed.get(file)?.get(item.at) !== item.value
        )
          fail(
            'Unexplained author reference prevents input retirement.',
            `${file}#${item.at}`,
          );
      } else if (item.value && typeof item.value === 'object') {
        for (const [key, child] of Object.entries(item.value)) {
          if (matches(key)) fail('Ambiguous reference in an author key.', file);
          pending.push({
            value: child,
            at: item.at + '/' + pointer(key),
            depth: item.depth + 1,
          });
        }
      }
    }
  };
  // New origin receipts deliberately contain original identity. Their strict
  // schema and metadata checks belong to the shared origin helper above.
  // Scan the prior manifest with only selected registrations removed; the
  // versioned index itself contains hashes/receipt paths, not former input paths.
  for (const path of snapshot.hashes.keys()) {
    if (removedPaths.has(path)) continue;
    const bytes =
      path === manifestPath
        ? manifestBytes
        : read(path, NATIVE_RESOURCE_LIMITS.fileBytes, false)!;
    if (path.endsWith('.glb')) {
      inspectJson(path, readGlbContainer(bytes).document);
      continue;
    }
    if (/\.(png|jpe?g|webp|wav|ogg|mp3|flac|ttf|woff2?|bin)$/iu.test(path)) {
      if (needles.some((n) => bytes.includes(Buffer.from(n))))
        fail('Ambiguous reference in opaque resource.', path);
      continue;
    }
    scannedTextBytes += bytes.length;
    if (scannedTextBytes > CHANGESET_SOURCE_BUDGET.bytes)
      fail('Reference scan source budget exceeded.');
    if (path.endsWith('.json')) {
      inspectJson(path, json(bytes, path));
      continue;
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return fail(
        'Unknown binary author document; input retirement refused.',
        path,
      );
    }
    if (matches(text)) fail('Author text references the selected input.', path);
    if (/\.(ts|js|mjs|cjs|tsx|jsx)$/iu.test(path)) {
      const scanner = ts.createScanner(
        ts.ScriptTarget.Latest,
        false,
        ts.LanguageVariant.Standard,
        text,
      );
      let token: ts.SyntaxKind;
      do {
        token = scanner.scan();
        if (matches(scanner.getTokenValue()))
          fail('Escaped author-script reference prevents retirement.', path);
      } while (token !== ts.SyntaxKind.EndOfFileToken);
    }
  }
  const writes = new Map<string, FileState>();
  writes.set(manifestPath, state(manifestPath, manifestBytes));
  for (const asset of selected) writes.set(asset.path, state(asset.path, null));
  for (const write of originPlan.writes) {
    if (
      guards.get(write.path)?.content !==
      state(write.path, write.before).content
    )
      fail('Origin receipt guard mismatch.');
    writes.set(write.path, state(write.path, write.after));
  }
  const before = [...guards.values()];
  const after = before.map((s) => writes.get(s.path) ?? s);
  const bytesOf = (s: FileState) =>
    s.content === null ? 0 : Buffer.byteLength(s.content, 'base64');
  return {
    label: 'Retire duplicate model import inputs',
    message: `Retire ${selected.length} byte-identical original input(s); preserve owned model sources and complete origin receipts.`,
    // This is the asset-source capture fingerprint, NOT workspaceFingerprint.
    // The caller must separately bind the ordinary workspace transaction guard.
    baseFingerprint: snapshot.fingerprint,
    fingerprintKind: 'changeset-asset-source' as const,
    before,
    after,
    data: {
      importId: input.importId,
      descriptorPath,
      descriptorHash: input.expectedDescriptorHash,
      retiredInputs: selected.map((a) => ({
        assetId: a.id,
        path: a.path,
        sha256: a.sha256,
        bytes: a.bytes,
      })),
      originReceipts: originPlan.receipts,
      reclaimedBytes: selected.reduce((n, a) => n + a.bytes, 0),
      sourceFingerprint: snapshot.fingerprint,
      scannedFiles: snapshot.hashes.size,
      scannedTextBytes,
      guardFiles: before.length,
      guardBytes: before.reduce((n, s) => n + bytesOf(s), 0),
      changedFiles: after.filter((s, i) => s.content !== before[i].content)
        .length,
      changedBeforeBytes: before.reduce(
        (n, s, i) => n + (s.content !== after[i].content ? bytesOf(s) : 0),
        0,
      ),
      scope:
        'Read-only retirement plan; complete candidate admission and guarded commit/undo remain with the ordinary ChangeSet.',
    },
  };
}
