import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { ModelImportService } from './model-import-service.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { queryModelResourceReferences } from './model-resource-references.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

const hash = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
type State = { path: string; content: string | null; encoding: 'base64' };
const state = (path: string, bytes: Buffer | null): State => ({
  path,
  content: bytes?.toString('base64') ?? null,
  encoding: 'base64',
});
function fail(message: string): never {
  throw new ModelDocumentError(
    'MODEL_IMPORT_RESOURCE_INVALID',
    '/resource',
    message,
  );
}

/** Plans only; shared resource commands own atomic writes and history. */
export class ModelImportResourceService {
  readonly root: string;
  readonly inspectorExecutable: string | undefined;
  constructor(root: string, inspectorExecutable?: string) {
    this.root = realpathSync(root);
    this.inspectorExecutable = inspectorExecutable;
  }
  private read(path: string, maximum = 2 * 1024 * 1024): Buffer | null {
    assertModelTransactionPaths(this.root, [path]);
    const target = join(this.root, path);
    if (!existsSync(target)) return null;
    const stat = lstatSync(target);
    if (!stat.isFile() || stat.size > maximum)
      fail('Resource file budget exceeded.');
    const bytes = readFileSync(target);
    if (bytes.length !== stat.size) fail('Resource changed during read.');
    return bytes;
  }
  private inspect(args: Record<string, unknown>) {
    if (
      typeof args.path !== 'string' ||
      !/^models\/imports\/[a-f0-9]{64}\/model\.import\.json$/.test(args.path)
    )
      fail('Expected a canonical import descriptor path.');
    if (
      typeof args.resourceId !== 'string' ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,180}$/.test(args.resourceId)
    )
      fail('Expected a stable resource ID.');
    if (!this.inspectorExecutable) fail('Native model inspector is required.');
    const descriptorBytes = this.read(args.path);
    if (!descriptorBytes) fail('Import descriptor is missing.');
    const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
    if (
      typeof descriptor.importId !== 'string' ||
      args.path !==
        `models/imports/${hash(descriptor.importId)}/model.import.json` ||
      descriptor.resourceId !== args.resourceId
    )
      fail('Resource does not belong to this import.');
    const source = new ModelImportService(
      this.root,
      this.inspectorExecutable,
    ).preparePublication({
      importId: descriptor.importId,
      expectedDescriptorHash: hash(descriptorBytes),
    });
    const manifestPath = 'assets/asset-manifest.json';
    const manifestBytes = this.read(manifestPath);
    if (!manifestBytes) fail('Asset manifest is missing.');
    const manifest = JSON.parse(manifestBytes.toString('utf8')) as {
      schemaVersion: string;
      assets: Record<string, unknown>[];
    };
    if (
      manifest.schemaVersion !== '1.0.0' ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.some((row) => !row || typeof row.id !== 'string') ||
      new Set(manifest.assets.map((row) => row.id)).size !==
        manifest.assets.length
    )
      fail('Invalid or duplicate asset identities.');
    const key = hash(args.resourceId);
    const artifactPath = `assets/models/${key}.glb`,
      settingsPath = `assets/import-settings/model-${key}.json`,
      provenancePath = `assets/provenance/model-${key}.json`;
    const artifact = this.read(artifactPath, 128 * 1024 * 1024),
      settingsBytes = this.read(settingsPath),
      provenanceBytes = this.read(provenancePath);
    const asset = manifest.assets.find((row) => row.id === args.resourceId);
    if (
      manifest.assets.some(
        (row) =>
          row.id !== args.resourceId &&
          [artifactPath, settingsPath, provenancePath].includes(
            String(row.path),
          ),
      )
    )
      fail('Publication path belongs to another asset.');
    let stale = false;
    if (asset) {
      const origin = asset.source as Record<string, unknown> | undefined;
      if (
        asset.kind !== 'mesh' ||
        asset.status !== 'ready' ||
        asset.path !== artifactPath ||
        asset.importSettings !== settingsPath ||
        asset.provenance !== provenancePath ||
        origin?.type !== 'imported-mesh' ||
        origin.path !== args.path ||
        origin.modelId !== source.modelId
      )
        fail('Published resource ownership mismatch.');
      if (
        !artifact ||
        !settingsBytes ||
        !provenanceBytes ||
        hash(artifact) !== asset.sha256 ||
        artifact.length !== asset.bytes ||
        hash(settingsBytes) !== asset.importSettingsSha256 ||
        hash(provenanceBytes) !== asset.provenanceSha256
      )
        fail('Published resource integrity mismatch.');
      const settings = JSON.parse(settingsBytes.toString('utf8')),
        provenance = JSON.parse(provenanceBytes.toString('utf8'));
      for (const metadata of [settings, provenance]) {
        if (
          metadata.resourceId !== args.resourceId ||
          metadata.sourcePath !== args.path ||
          metadata.sourceHash !== origin.sourceHash ||
          metadata.artifactHash !== asset.sha256
        )
          fail('Published metadata does not match its resource.');
      }
      stale =
        origin.sourceHash !== source.descriptorHash ||
        source.output.sha256 !== asset.sha256;
    } else if (artifact || settingsBytes || provenanceBytes)
      fail('Unregistered files occupy publication paths.');
    return {
      source,
      manifest,
      manifestPath,
      manifestBytes,
      asset,
      artifact,
      settingsBytes,
      provenanceBytes,
      artifactPath,
      settingsPath,
      provenancePath,
      stale,
    };
  }
  query(args: Record<string, unknown>) {
    return this.queryWithGuards(args).data;
  }
  /** Private receipt for an isolated read; callers must recheck before showing it. */
  queryWithGuards(args: Record<string, unknown>) {
    if (Object.keys(args).length !== 2) fail('Expected path and resourceId.');
    const current = this.inspect(args);
    const { source, asset, artifact, stale } = current;
    const data = {
      resourceId: source.resourceId as string,
      sourcePath: source.descriptorPath,
      artifactPath: current.artifactPath,
      status: !asset ? 'unpublished' : stale ? 'stale' : 'ready',
      diagnostics: stale
        ? [
            {
              code: 'MODEL_RESOURCE_STALE',
              path: source.descriptorPath,
              message:
                'Imported source or export adapter changed; republish before building.',
            },
          ]
        : [],
      canPublish: true,
      sourceHash: source.descriptorHash,
      sourceOrigin: source.origin ?? {
        kind: 'imported-mesh',
        importId: source.importId,
      },
      exportCompatibility: source.output.exportCompatibility,
      manifestHash: hash(current.manifestBytes),
      artifactHash: artifact ? hash(artifact) : null,
      textureDependencies: [] as {
        resourceId: string;
        path: string;
        sha256: string;
        mimeType: string;
      }[],
      sourceDependencies: source.guards.map((guard) => guard.path),
      publishedSourceHash:
        (asset?.source as Record<string, unknown> | undefined)?.sourceHash ??
        null,
      metadata: asset
        ? {
            importSettings: current.settingsPath,
            provenance: current.provenancePath,
          }
        : null,
    };
    const states = [
      ...source.guards,
      state(current.manifestPath, current.manifestBytes),
      state(current.artifactPath, artifact),
      state(current.settingsPath, current.settingsBytes),
      state(current.provenancePath, current.provenanceBytes),
    ];
    return {
      data,
      guards: states.map((entry) => ({
        path: entry.path,
        sha256:
          entry.content === null
            ? null
            : hash(Buffer.from(entry.content, 'base64')),
        bytes:
          entry.content === null
            ? null
            : Buffer.byteLength(entry.content, 'base64'),
      })),
    };
  }
  publish(args: Record<string, unknown>) {
    const fields = [
      'path',
      'resourceId',
      'expectedSourceHash',
      'expectedManifestHash',
      'expectedArtifactHash',
    ];
    if (
      Object.keys(args).some(
        (key) => !fields.includes(key) && key !== 'expectedReferenceRevision',
      ) ||
      fields.some((key) => !Object.hasOwn(args, key))
    )
      fail('Expected source/manifest/artifact publication preconditions.');
    for (const field of fields.filter((field) =>
      field.startsWith('expected'),
    )) {
      if (field === 'expectedArtifactHash' && args[field] === null) continue;
      if (
        typeof args[field] !== 'string' ||
        !/^[a-f0-9]{64}$/.test(args[field])
      )
        fail('Invalid publication precondition hash.');
    }
    const current = this.inspect(args);
    const { source, artifact, asset, manifest } = current;
    if (
      args.expectedSourceHash !== source.descriptorHash ||
      args.expectedManifestHash !== hash(current.manifestBytes) ||
      args.expectedArtifactHash !== (artifact ? hash(artifact) : null)
    )
      fail('Publication conflict; inspect current revisions first.');
    const referenceGuards: State[] = [];
    if (Object.hasOwn(args, 'expectedReferenceRevision')) {
      const references = queryModelResourceReferences(this.root, {
        resourceId: args.resourceId,
      });
      if (
        !references.complete ||
        args.expectedReferenceRevision !== references.revision
      )
        fail('Resource references changed or are incomplete.');
      for (const file of references.documents) {
        const bytes = this.read(file.path, 8 * 1024 * 1024);
        if (!bytes || hash(bytes) !== file.sha256)
          fail('Reference changed during publication.');
        referenceGuards.push(state(file.path, bytes));
      }
    }
    const output = source.output;
    const common = {
      schemaVersion: '1.0.0',
      resourceId: source.resourceId,
      sourcePath: source.descriptorPath,
      sourceHash: source.descriptorHash,
      artifactHash: output.sha256,
    };
    const settings = {
      ...common,
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      exporterVersion: output.exporterVersion,
      adapterTuple: output.adapterTuple,
      geometryHash: output.geometryHash,
      transformsBaked: true,
      exportCompatibility: output.exportCompatibility,
      settings: source.report.settings,
      compatibilityReport: source.report,
    };
    const provenance = {
      ...common,
      type: 'imported-mesh',
      importId: source.importId,
      modelId: source.modelId,
      license: source.license,
      ...(source.origin ? { origin: source.origin } : {}),
      ...(source.textureSnapshots.length
        ? {
            licenseScope: 'source-model-only',
            textureSnapshots: source.textureSnapshots,
          }
        : {}),
      snapshotHash: source.report.snapshotHash,
      sourceDependencies: source.report.dependencies,
    };
    const settingsBytes = Buffer.from(json(settings)),
      provenanceBytes = Buffer.from(json(provenance));
    if (
      settingsBytes.length > 2 * 1024 * 1024 ||
      provenanceBytes.length > 2 * 1024 * 1024
    )
      fail('Publication metadata budget exceeded.');
    const nextAsset = {
      id: source.resourceId,
      path: current.artifactPath,
      kind: 'mesh',
      mime: 'model/gltf-binary',
      bytes: output.bytes.length,
      sha256: output.sha256,
      status: 'ready',
      source: {
        type: 'imported-mesh',
        path: source.descriptorPath,
        modelId: source.modelId,
        sourceHash: source.descriptorHash,
      },
      importSettings: current.settingsPath,
      importSettingsSha256: hash(settingsBytes),
      provenance: current.provenancePath,
      provenanceSha256: hash(provenanceBytes),
    };
    manifest.assets = asset
      ? manifest.assets.map((row) =>
          row.id === source.resourceId ? nextAsset : row,
        )
      : [...manifest.assets, nextAsset];
    const nextManifest = Buffer.from(json(manifest));
    if (nextManifest.length > 2 * 1024 * 1024)
      fail('Asset manifest budget exceeded.');
    const guards = [...source.guards, ...referenceGuards];
    return {
      label: `发布导入模型 ${source.modelId}`,
      message: '导入模型 GLB、资源清单及来源作为同一事务发布。',
      before: [
        ...guards,
        state(current.manifestPath, current.manifestBytes),
        state(current.artifactPath, artifact),
        state(current.settingsPath, current.settingsBytes),
        state(current.provenancePath, current.provenanceBytes),
      ],
      after: [
        ...guards,
        state(current.manifestPath, nextManifest),
        state(current.artifactPath, output.bytes),
        state(current.settingsPath, settingsBytes),
        state(current.provenancePath, provenanceBytes),
      ],
      data: {
        resourceId: source.resourceId,
        path: current.artifactPath,
        sourceHash: source.descriptorHash,
        artifactHash: output.sha256,
        geometryHash: output.geometryHash,
        partCount: output.partCount,
        triangleCount: output.triangleCount,
        exportCompatibility: output.exportCompatibility,
      },
    };
  }
}
