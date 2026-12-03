import { readModelResourceBytes } from './model-resource-read.ts';
import { readModelMaterialInputs } from './model-material-inputs.ts';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';

import { ModelAuthoringService } from './model-authoring-service.ts';
import { exportModelGlb, MODEL_GLB_EXPORTER } from './model-glb.ts';
import { modelExportCompatibility } from './model-export-compatibility.ts';
import { MODEL_ADAPTER_TUPLE, modelAdapterTuple } from './model-build.ts';
import { type ModelRecipe } from './model-types.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { inspectModelImageAsync } from './model-image-inspection.ts';
import { SceneAuthoringService } from '../workspace/scene-authoring-service.ts';
import { queryModelResourceReferences } from './model-resource-references.ts';
import { ModelImportResourceService } from './model-import-resource-service.ts';

type FileState = {
  path: string;
  content: string | null;
  encoding?: 'utf8' | 'base64';
};
const hash = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
import { materialTextureIds } from './material-textures.ts';
const textureIds = (recipe: ModelRecipe) =>
  recipe.materials.flatMap(materialTextureIds);
function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}

/** Plans only; the shared registry owns locking, durable journal, writes and rollback. */
export class ModelResourceService {
  readonly root: string;
  readonly inspectorExecutable: string | undefined;
  constructor(root: string, inspectorExecutable?: string) {
    this.root = realpathSync(root);
    this.inspectorExecutable = inspectorExecutable;
  }

  private textures(resourceIds: string[], assets: Record<string, unknown>[]) {
    const ids = [...new Set(resourceIds)].sort();
    let total = 0;
    return ids.map((resourceId) => {
      const asset = assets.find((row) => row.id === resourceId);
      if (
        !asset ||
        asset.kind !== 'image' ||
        asset.status !== 'ready' ||
        typeof asset.path !== 'string' ||
        !asset.path.startsWith('assets/') ||
        (asset.mime !== 'image/png' && asset.mime !== 'image/jpeg')
      )
        return fail(
          'MODEL_TEXTURE_RESOURCE_INVALID',
          '/materials',
          `Expected a ready PNG/JPEG image resource: ${resourceId}`,
        );
      assertModelTransactionPaths(this.root, [asset.path]);
      const bytes = readModelResourceBytes(
        this.root,
        asset.path,
        128 * 1024 * 1024,
      );
      if (
        !bytes ||
        bytes.length !== asset.bytes ||
        hash(bytes) !== asset.sha256
      )
        return fail(
          'MODEL_TEXTURE_INTEGRITY',
          asset.path,
          'Texture bytes do not match the asset manifest.',
        );
      total += bytes.length;
      if (total > 128 * 1024 * 1024)
        return fail(
          'MODEL_TEXTURE_BUDGET',
          '/materials',
          'Texture dependency budget exceeded.',
        );
      return {
        resourceId,
        path: asset.path,
        sha256: hash(bytes),
        mimeType: asset.mime as 'image/png' | 'image/jpeg',
        bytes,
      };
    });
  }

  async previewTexture(
    resourceId: string,
    expectedSha256: string,
    signal?: AbortSignal,
  ) {
    if (
      typeof resourceId !== 'string' ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,159}$/.test(resourceId) ||
      typeof expectedSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(expectedSha256)
    )
      fail(
        'MODEL_TEXTURE_ARGUMENT',
        '/resourceId',
        'Expected a stable image ID and SHA-256.',
      );
    if (signal?.aborted)
      fail(
        'MODEL_TEXTURE_CANCELLED',
        '/resourceId',
        'Texture preview cancelled.',
      );
    const manifestBytes = readModelResourceBytes(
      this.root,
      'assets/asset-manifest.json',
    );
    let manifest;
    try {
      manifest = JSON.parse(manifestBytes?.toString('utf8') ?? '');
    } catch {
      fail('MODEL_RESOURCE_MANIFEST', '/assets', 'Invalid asset manifest.');
    }
    if (
      !manifest ||
      manifest.schemaVersion !== '1.0.0' ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.some(
        (row: unknown) =>
          !row ||
          typeof row !== 'object' ||
          typeof (row as { id?: unknown }).id !== 'string',
      ) ||
      new Set(manifest.assets.map((row: { id: string }) => row.id)).size !==
        manifest.assets.length
    )
      fail(
        'MODEL_RESOURCE_MANIFEST',
        '/assets',
        'Invalid asset manifest or duplicate identities.',
      );
    const texture = this.textures([resourceId], manifest.assets)[0];
    if (texture.sha256 !== expectedSha256)
      fail(
        'MODEL_TEXTURE_CONFLICT',
        '/expectedSha256',
        'Texture changed; refresh the resource list.',
      );
    if (!this.inspectorExecutable)
      fail(
        'MODEL_TEXTURE_INSPECTOR_UNAVAILABLE',
        '/resourceId',
        'Native texture inspector is unavailable.',
      );
    const media = await inspectModelImageAsync(
      texture.bytes,
      texture.mimeType,
      this.inspectorExecutable,
      signal,
    );
    const currentManifest = readModelResourceBytes(
      this.root,
      'assets/asset-manifest.json',
    );
    const current = readModelResourceBytes(
      this.root,
      texture.path,
      128 * 1024 * 1024,
    );
    if (
      !currentManifest ||
      !manifestBytes ||
      hash(currentManifest) !== hash(manifestBytes) ||
      !current ||
      hash(current) !== texture.sha256
    )
      fail(
        'MODEL_TEXTURE_CONFLICT',
        '/expectedSha256',
        'Texture resources changed during inspection.',
      );
    return {
      resourceId,
      ...media,
      dataUrl: `data:${texture.mimeType};base64,${texture.bytes.toString('base64')}`,
    };
  }

  /** Read-only candidate for observation. Never publishes or modifies a manifest. */
  prepareObservation(path: string, expectedSourceHash: string) {
    const source = new ModelAuthoringService(this.root).query(path);
    if (
      !/^[a-f0-9]{64}$/.test(expectedSourceHash) ||
      source.sourceHash !== expectedSourceHash
    )
      fail(
        'MODEL_OBSERVATION_SOURCE_CONFLICT',
        '/expectedSourceHash',
        'Model source changed before observation.',
      );
    const manifestPath = 'assets/asset-manifest.json';
    const manifestBytes = readModelResourceBytes(this.root, manifestPath);
    let manifest: {
      schemaVersion?: string;
      assets?: Record<string, unknown>[];
    };
    try {
      manifest = JSON.parse(manifestBytes?.toString('utf8') ?? '');
    } catch {
      fail('MODEL_RESOURCE_MANIFEST', manifestPath, 'Invalid asset manifest.');
    }
    if (
      !manifest ||
      manifest.schemaVersion !== '1.0.0' ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.some((row) => !row || typeof row.id !== 'string') ||
      new Set(manifest.assets.map((row) => row.id)).size !==
        manifest.assets.length
    )
      fail(
        'MODEL_RESOURCE_MANIFEST',
        manifestPath,
        'Invalid or duplicate asset identities.',
      );
    const materialInputs = readModelMaterialInputs(
      this.root,
      source.recipe,
      manifest.assets,
    );
    const textures = this.textures(
      textureIds(materialInputs.recipe),
      manifest.assets,
    );
    if (textures.length && !this.inspectorExecutable)
      fail(
        'MODEL_TEXTURE_INSPECTOR_UNAVAILABLE',
        '/materials',
        'A trusted native texture inspector is required.',
      );
    const output = exportModelGlb(
      source.source,
      textures.length
        ? {
            inspectorExecutable: this.inspectorExecutable!,
            images: new Map(
              textures.map((texture) => [
                texture.resourceId,
                { bytes: texture.bytes, mimeType: texture.mimeType },
              ]),
            ),
          }
        : undefined,
      materialInputs.sources,
      // Preserve authoring vertex identities through normal republish so existing
      // animation bindings survive material edits and render-vertex splitting.
      { includeSourceVertexIds: true },
    );
    const guards = [
      {
        path: source.path,
        sha256: source.sourceHash,
        bytes: Buffer.byteLength(source.source),
      },
      {
        path: manifestPath,
        sha256: hash(manifestBytes!),
        bytes: manifestBytes!.length,
      },
      ...materialInputs.dependencies.map((d) => ({
        path: d.path,
        sha256: d.sha256,
        bytes: d.bytes.length,
      })),
      ...textures.map((texture) => ({
        path: texture.path,
        sha256: texture.sha256,
        bytes: texture.bytes.length,
      })),
    ];
    this.verifyObservationGuards(guards);
    return { source, output, guards, materialSources: materialInputs.sources };
  }

  /** Recheck after asynchronous capture, before returning images to a caller. */
  verifyObservationGuards(guards: readonly { path: string; sha256: string }[]) {
    for (const guard of guards) {
      const current = readModelResourceBytes(
        this.root,
        guard.path,
        128 * 1024 * 1024,
      );
      if (!current || hash(current) !== guard.sha256)
        fail(
          'MODEL_OBSERVATION_SOURCE_CONFLICT',
          guard.path,
          'Model or dependency changed during observation.',
        );
    }
  }

  query(args: Record<string, unknown>) {
    if (
      typeof args.path === 'string' &&
      args.path.endsWith('/model.import.json')
    )
      return new ModelImportResourceService(
        this.root,
        this.inspectorExecutable,
      ).query(args);
    if (
      Object.keys(args).length !== 2 ||
      typeof args.resourceId !== 'string' ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,180}$/.test(args.resourceId) ||
      !Object.hasOwn(args, 'path')
    )
      fail(
        'MODEL_RESOURCE_ARGUMENT',
        '',
        'Expected path and semantic resourceId.',
      );
    const authoring = new ModelAuthoringService(this.root);
    const sourcePath = authoring.path(args.path).path;
    const diagnostics: { code: string; path: string; message: string }[] = [];
    let source: ReturnType<ModelAuthoringService['query']> | null = null;
    try {
      source = authoring.query(sourcePath);
    } catch (error) {
      if (!(error instanceof ModelDocumentError)) throw error;
      diagnostics.push(error.diagnostic);
    }
    const manifestPath = 'assets/asset-manifest.json';
    const manifestBytes = readModelResourceBytes(this.root, manifestPath);
    if (!manifestBytes)
      fail('MODEL_RESOURCE_MANIFEST', manifestPath, 'Missing asset manifest.');
    let manifest: {
      schemaVersion?: string;
      assets?: Record<string, unknown>[];
    } | null;
    try {
      manifest = JSON.parse(manifestBytes.toString('utf8'));
    } catch {
      fail(
        'MODEL_RESOURCE_MANIFEST',
        manifestPath,
        'Asset manifest must be valid JSON.',
      );
    }
    if (
      !manifest ||
      manifest.schemaVersion !== '1.0.0' ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.some((row) => !row || typeof row.id !== 'string') ||
      new Set(manifest.assets.map((row) => row.id)).size !==
        manifest.assets.length
    )
      fail(
        'MODEL_RESOURCE_MANIFEST',
        manifestPath,
        'Invalid manifest or duplicate resource identity.',
      );
    const asset = manifest.assets.find((row) => row.id === args.resourceId);
    const key = hash(args.resourceId);
    const artifactPath = `assets/models/${key}.glb`;
    const settingsPath = `assets/import-settings/model-${key}.json`;
    const provenancePath = `assets/provenance/model-${key}.json`;
    let artifactHash: string | null = null;
    let stale = false;
    const report = (code: string, path: string, message: string) =>
      diagnostics.push({ code, path, message });
    let exportCompatibility: ReturnType<
      typeof modelExportCompatibility
    > | null = null;
    let textureDependencies: {
      resourceId: string;
      path: string;
      sha256: string;
      mimeType: string;
    }[] = [];
    let materialDependencies: {
      resourceId: string;
      path: string;
      sha256: string;
    }[] = [];
    let expectedAdapter = modelAdapterTuple(
      source?.recipe.generatorVersion ?? MODEL_ADAPTER_TUPLE.generator,
      false,
    );
    if (source) {
      try {
        const materials = readModelMaterialInputs(
          this.root,
          source.recipe,
          manifest.assets,
        );
        exportCompatibility = modelExportCompatibility(
          materials.recipe.materials,
        );
        expectedAdapter = modelAdapterTuple(
          materials.recipe.generatorVersion,
          materials.recipe.materials.some((material) => material.normalTexture),
        );
        materialDependencies = materials.dependencies.map(
          ({ resourceId, path, sha256 }) => ({ resourceId, path, sha256 }),
        );
        textureDependencies = this.textures(
          textureIds(materials.recipe),
          manifest.assets,
        ).map(({ bytes: _bytes, ...record }) => record);
      } catch (error) {
        if (error instanceof ModelDocumentError)
          diagnostics.push(error.diagnostic);
        else throw error;
      }
    }
    if (asset) {
      if (asset.kind !== 'mesh' || asset.status !== 'ready')
        report(
          'MODEL_RESOURCE_KIND',
          '/resourceId',
          'Expected a ready mesh resource.',
        );
      const origin = asset.source as Record<string, unknown> | undefined;
      if (
        asset.path !== artifactPath ||
        asset.importSettings !== settingsPath ||
        asset.provenance !== provenancePath ||
        origin?.type !== 'model-recipe' ||
        origin.path !== sourcePath ||
        (source && origin.modelId !== source.recipe.modelId)
      )
        report(
          'MODEL_RESOURCE_OWNERSHIP',
          '/resourceId',
          'Resource identity or paths do not match this source.',
        );
      for (const [path, expected] of [
        [artifactPath, asset.sha256],
        [settingsPath, asset.importSettingsSha256],
        [provenancePath, asset.provenanceSha256],
      ] as const) {
        try {
          const bytes = readModelResourceBytes(
            this.root,
            path,
            path === artifactPath ? 128 * 1024 * 1024 : 32 * 1024 * 1024,
          );
          if (!bytes)
            report(
              'MODEL_RESOURCE_MISSING',
              path,
              'Published resource dependency is missing.',
            );
          else {
            const actual = hash(bytes);
            if (path === artifactPath) artifactHash = actual;
            if (actual !== expected)
              report(
                'MODEL_RESOURCE_INTEGRITY',
                path,
                'Published bytes differ from the recorded hash.',
              );
            if (path === settingsPath && actual === expected) {
              let settings: Record<string, unknown> | null = null;
              try {
                settings = JSON.parse(bytes.toString('utf8'));
              } catch {
                report(
                  'MODEL_RESOURCE_METADATA',
                  path,
                  'Import settings are not valid JSON.',
                );
              }
              if (
                !settings ||
                settings.resourceId !== args.resourceId ||
                settings.sourcePath !== sourcePath ||
                settings.sourceHash !== origin?.sourceHash ||
                settings.artifactHash !== asset.sha256
              )
                report(
                  'MODEL_RESOURCE_METADATA',
                  path,
                  'Import settings do not match the published resource.',
                );
              else {
                if (
                  JSON.stringify(settings.materialDependencies ?? []) !==
                  JSON.stringify(materialDependencies)
                ) {
                  stale = true;
                  report(
                    'MODEL_RESOURCE_MATERIAL_STALE',
                    path,
                    'Material sources changed since publication.',
                  );
                }
                if (
                  JSON.stringify(settings.textureDependencies ?? []) !==
                  JSON.stringify(textureDependencies)
                ) {
                  stale = true;
                  report(
                    'MODEL_RESOURCE_TEXTURE_STALE',
                    path,
                    'Texture resources changed since publication.',
                  );
                }
                if (
                  settings.exporterVersion !== MODEL_GLB_EXPORTER ||
                  JSON.stringify(settings.adapterTuple) !==
                    JSON.stringify(expectedAdapter)
                ) {
                  stale = true;
                  report(
                    'MODEL_RESOURCE_ADAPTER_STALE',
                    path,
                    'Rebuild with the current exporter and adapter versions.',
                  );
                }
              }
            }
          }
        } catch (error) {
          if (!(error instanceof ModelDocumentError)) throw error;
          diagnostics.push(error.diagnostic);
        }
      }
      stale ||= !!source && source.sourceHash !== origin?.sourceHash;
    } else {
      for (const path of [artifactPath, settingsPath, provenancePath])
        if (readModelResourceBytes(this.root, path))
          report(
            'MODEL_RESOURCE_ORPHAN',
            path,
            'Unregistered files occupy the resource destination.',
          );
    }
    const status = diagnostics.some(
      (item) =>
        ![
          'MODEL_RESOURCE_ADAPTER_STALE',
          'MODEL_RESOURCE_TEXTURE_STALE',
          'MODEL_RESOURCE_MATERIAL_STALE',
        ].includes(item.code),
    )
      ? 'invalid'
      : !asset
        ? 'unpublished'
        : stale
          ? 'stale'
          : 'ready';
    if (stale)
      report(
        'MODEL_RESOURCE_STALE',
        sourcePath,
        'Source or build adapter changed since publication; rebuild before packaging.',
      );
    return {
      resourceId: args.resourceId,
      sourcePath,
      artifactPath,
      status,
      diagnostics,
      canPublish: status !== 'invalid',
      sourceHash: source?.sourceHash ?? null,
      sourceOrigin: source?.recipe.origin ?? null,
      exportCompatibility,
      manifestHash: hash(manifestBytes),
      artifactHash,
      textureDependencies,
      materialDependencies,
      publishedSourceHash:
        (asset?.source as Record<string, unknown> | undefined)?.sourceHash ??
        null,
      metadata: asset
        ? { importSettings: settingsPath, provenance: provenancePath }
        : null,
    };
  }

  bind(args: Record<string, unknown>) {
    const fields = [
      'path',
      'resourceId',
      'scene',
      'objectId',
      'componentId',
      'expectedSceneHash',
      'expectedSourceHash',
      'expectedManifestHash',
      'expectedArtifactHash',
    ];
    if (
      Object.keys(args).some((key) => !fields.includes(key)) ||
      fields.some((key) => typeof args[key] !== 'string' || !args[key]) ||
      fields
        .filter((key) => key.startsWith('expected'))
        .some((key) => !/^[a-f0-9]{64}$/.test(args[key] as string))
    )
      fail(
        'MODEL_BIND_ARGUMENT',
        '',
        'Expected source/resource and scene/object/component IDs with SHA-256 preconditions.',
      );
    const scenePath = args.scene as string;
    assertModelTransactionPaths(this.root, [scenePath]);
    const sceneBytes = readModelResourceBytes(this.root, scenePath);
    if (!sceneBytes || hash(sceneBytes) !== args.expectedSceneHash)
      fail(
        'MODEL_BIND_CONFLICT',
        scenePath,
        'Scene changed; refresh before binding.',
      );
    const resource = this.query({
      path: args.path,
      resourceId: args.resourceId,
    });
    if (resource.status !== 'ready')
      fail(
        'MODEL_BIND_NOT_READY',
        '/resourceId',
        `Model resource must be ready before binding (${resource.status}).`,
      );
    if (
      resource.sourceHash !== args.expectedSourceHash ||
      resource.manifestHash !== args.expectedManifestHash ||
      resource.artifactHash !== args.expectedArtifactHash
    )
      fail(
        'MODEL_BIND_CONFLICT',
        '/resourceId',
        'Model resource changed; refresh before binding.',
      );
    const authoring = new SceneAuthoringService(this.root);
    const scene = authoring.readScene(scenePath);
    const object = scene.objects.find((item) => item.id === args.objectId);
    const component = object?.components.find(
      (item) => item.id === args.componentId,
    );
    if (!component || component.type !== 'render:mesh3d')
      fail(
        'MODEL_BIND_TARGET',
        '/componentId',
        'Expected an existing render:mesh3d component on the specified object.',
      );
    const mutation = authoring.mutate('scene.component.update', {
      scene: scenePath,
      objectId: args.objectId,
      componentId: args.componentId,
      data: { mesh: args.resourceId },
    });
    const dependencies = [
      ...new Set([
        resource.sourcePath,
        'assets/asset-manifest.json',
        resource.artifactPath,
        resource.metadata!.importSettings,
        resource.metadata!.provenance,
        ...('sourceDependencies' in resource
          ? resource.sourceDependencies
          : []),
        ...resource.textureDependencies.map((texture) => texture.path),
        ...('materialDependencies' in resource
          ? resource.materialDependencies.map((material) => material.path)
          : []),
      ]),
    ];
    if (dependencies.includes(scenePath))
      fail(
        'MODEL_BIND_TARGET',
        '/scene',
        'Scene cannot overlap a model resource dependency.',
      );
    const guards: FileState[] = dependencies.map((path) => {
      const bytes = readModelResourceBytes(this.root, path, 128 * 1024 * 1024);
      if (!bytes)
        fail('MODEL_BIND_CONFLICT', path, 'Resource dependency changed.');
      return { path, content: bytes.toString('base64'), encoding: 'base64' };
    });
    return {
      label: `绑定模型资源 ${String(args.resourceId)}`,
      message: '已绑定稳定模型资源 ID；其他组件和碰撞体未改变。',
      before: [...mutation.before, ...guards],
      after: [...mutation.after, ...guards],
      data: {
        scene: scenePath,
        objectId: object!.id,
        componentId: component.id,
        resourceId: args.resourceId,
        previousResourceId: component.data.mesh,
        sourceHash: resource.sourceHash,
        artifactHash: resource.artifactHash,
      },
    };
  }

  publish(args: Record<string, unknown>) {
    if (
      typeof args.path === 'string' &&
      args.path.endsWith('/model.import.json')
    )
      return new ModelImportResourceService(
        this.root,
        this.inspectorExecutable,
      ).publish(args);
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
      fail(
        'MODEL_RESOURCE_ARGUMENT',
        '',
        'Expected path, resourceId and source/manifest/artifact preconditions.',
      );
    const {
      resourceId,
      expectedSourceHash,
      expectedManifestHash,
      expectedArtifactHash,
    } = args;
    if (
      typeof resourceId !== 'string' ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]{0,180}$/.test(resourceId)
    )
      fail(
        'MODEL_RESOURCE_ARGUMENT',
        '/resourceId',
        'Expected a bounded semantic resource ID.',
      );
    const referenceGuards: FileState[] = [];
    if (Object.hasOwn(args, 'expectedReferenceRevision')) {
      if (
        typeof args.expectedReferenceRevision !== 'string' ||
        !/^[a-f0-9]{64}$/.test(args.expectedReferenceRevision)
      )
        fail(
          'MODEL_REFERENCE_ARGUMENT',
          '/expectedReferenceRevision',
          'Expected the reference query revision.',
        );
      const references = queryModelResourceReferences(this.root, {
        resourceId,
      });
      if (
        !references.complete ||
        references.revision !== args.expectedReferenceRevision
      )
        fail(
          'MODEL_REFERENCE_CONFLICT',
          '/expectedReferenceRevision',
          'References changed or scan is incomplete; inspect the impact again.',
        );
      for (const document of references.documents) {
        const bytes = readModelResourceBytes(
          this.root,
          document.path,
          8 * 1024 * 1024,
        );
        if (!bytes || hash(bytes) !== document.sha256)
          fail(
            'MODEL_REFERENCE_CONFLICT',
            document.path,
            'Reference document changed.',
          );
        referenceGuards.push({
          path: document.path,
          content: bytes.toString('base64'),
          encoding: 'base64',
        });
      }
    }
    for (const [name, value] of Object.entries({
      expectedSourceHash,
      expectedManifestHash,
      expectedArtifactHash,
    }))
      if (
        !(name === 'expectedArtifactHash' && value === null) &&
        (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
      )
        fail(
          'MODEL_RESOURCE_ARGUMENT',
          `/${name}`,
          'Expected SHA-256, or null for an absent artifact.',
        );
    const source = new ModelAuthoringService(this.root).query(args.path);
    if (source.sourceHash !== expectedSourceHash)
      fail(
        'MODEL_SOURCE_CONFLICT',
        '/expectedSourceHash',
        'Model source changed; inspect and rebuild.',
      );
    const manifestPath = 'assets/asset-manifest.json';
    const manifestBytes = readModelResourceBytes(this.root, manifestPath);
    if (!manifestBytes || hash(manifestBytes) !== expectedManifestHash)
      fail(
        'MODEL_RESOURCE_CONFLICT',
        '/expectedManifestHash',
        'Asset manifest changed.',
      );
    let parsedManifest: unknown;
    try {
      parsedManifest = JSON.parse(manifestBytes.toString('utf8'));
    } catch {
      fail(
        'MODEL_RESOURCE_MANIFEST',
        manifestPath,
        'Asset manifest must be valid JSON.',
      );
    }
    if (
      !parsedManifest ||
      typeof parsedManifest !== 'object' ||
      Array.isArray(parsedManifest)
    )
      fail(
        'MODEL_RESOURCE_MANIFEST',
        manifestPath,
        'Asset manifest must be an object.',
      );
    const manifest = parsedManifest as {
      schemaVersion: string;
      assets: Record<string, unknown>[];
    };
    if (
      manifest.schemaVersion !== '1.0.0' ||
      !Array.isArray(manifest.assets) ||
      manifest.assets.some((asset) => !asset || typeof asset.id !== 'string') ||
      new Set(manifest.assets.map((asset) => asset.id)).size !==
        manifest.assets.length
    )
      fail(
        'MODEL_RESOURCE_MANIFEST',
        manifestPath,
        'Invalid asset manifest or duplicate identities.',
      );
    const key = hash(resourceId);
    const artifactPath = `assets/models/${key}.glb`;
    const settingsPath = `assets/import-settings/model-${key}.json`;
    const provenancePath = `assets/provenance/model-${key}.json`;
    const oldAsset = manifest.assets.find((asset) => asset.id === resourceId);
    const oldBytes = readModelResourceBytes(
      this.root,
      artifactPath,
      128 * 1024 * 1024,
    );
    const oldSettings = readModelResourceBytes(this.root, settingsPath);
    const oldProvenance = readModelResourceBytes(this.root, provenancePath);
    if (oldAsset) {
      const origin = oldAsset.source as Record<string, unknown> | undefined;
      if (
        oldAsset.path !== artifactPath ||
        origin?.type !== 'model-recipe' ||
        origin.path !== source.path ||
        origin.modelId !== source.recipe.modelId
      )
        fail(
          'MODEL_RESOURCE_OWNERSHIP',
          '/resourceId',
          'Existing resource belongs to another source.',
        );
      if (
        !oldBytes ||
        !oldSettings ||
        !oldProvenance ||
        hash(oldBytes) !== expectedArtifactHash ||
        oldAsset.sha256 !== expectedArtifactHash ||
        hash(oldSettings) !== oldAsset.importSettingsSha256 ||
        hash(oldProvenance) !== oldAsset.provenanceSha256
      )
        fail(
          'MODEL_RESOURCE_CONFLICT',
          '/expectedArtifactHash',
          'Published artifact or metadata is missing/changed.',
        );
    } else if (
      expectedArtifactHash !== null ||
      oldBytes ||
      oldSettings ||
      oldProvenance
    )
      fail(
        'MODEL_RESOURCE_CONFLICT',
        '/expectedArtifactHash',
        'Create requires absent resource files and a null artifact hash.',
      );
    if (
      manifest.assets.some(
        (asset) => asset.id !== resourceId && asset.path === artifactPath,
      )
    )
      fail(
        'MODEL_RESOURCE_OWNERSHIP',
        artifactPath,
        'Artifact path already belongs to another resource.',
      );
    const materialInputs = readModelMaterialInputs(
      this.root,
      source.recipe,
      manifest.assets,
    );
    const materialDependencies = materialInputs.dependencies.map(
      ({ resourceId, path, sha256 }) => ({ resourceId, path, sha256 }),
    );
    const textures = this.textures(
      textureIds(materialInputs.recipe),
      manifest.assets,
    );
    if (textures.length && !this.inspectorExecutable)
      fail(
        'MODEL_TEXTURE_INSPECTOR_UNAVAILABLE',
        '/materials',
        'A trusted native texture inspector is required.',
      );
    const textureDependencies = textures.map(
      ({ bytes: _bytes, ...record }) => record,
    );
    const output = exportModelGlb(
      source.source,
      textures.length
        ? {
            inspectorExecutable: this.inspectorExecutable!,
            images: new Map(
              textures.map((texture) => [
                texture.resourceId,
                { bytes: texture.bytes, mimeType: texture.mimeType },
              ]),
            ),
          }
        : undefined,
      materialInputs.sources,
      { includeSourceVertexIds: true },
    );
    const settings = {
      schemaVersion: '1.0.0',
      resourceId,
      sourcePath: source.path,
      sourceHash: output.sourceHash,
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      exporterVersion: output.exporterVersion,
      adapterTuple: output.adapterTuple,
      geometryHash: output.geometryHash,
      artifactHash: output.sha256,
      transformsBaked: true,
      materialSubset: 'forgepilot-static-materials-v1',
      exportCompatibility: output.exportCompatibility,
      textureDependencies,
      materialDependencies,
    };
    const provenance = {
      schemaVersion: '1.0.0',
      type: 'model-recipe',
      resourceId,
      modelId: output.modelId,
      sourcePath: source.path,
      sourceHash: output.sourceHash,
      artifactHash: output.sha256,
      exporterVersion: output.exporterVersion,
      license: 'unspecified',
      ...(source.recipe.origin ? { origin: source.recipe.origin } : {}),
      textureDependencies,
      materialDependencies,
    };
    const asset = {
      id: resourceId,
      path: artifactPath,
      kind: 'mesh',
      mime: 'model/gltf-binary',
      bytes: output.bytes.length,
      sha256: output.sha256,
      status: 'ready',
      source: {
        type: 'model-recipe',
        ...(source.recipe.schemaVersion === '1.2.0' ? { schemaVersion: source.recipe.schemaVersion } : {}),
        path: source.path,
        modelId: output.modelId,
        sourceHash: output.sourceHash,
      },
      importSettings: settingsPath,
      provenance: provenancePath,
      importSettingsSha256: hash(json(settings)),
      provenanceSha256: hash(json(provenance)),
    };
    manifest.assets = oldAsset
      ? manifest.assets.map((row) => (row.id === resourceId ? asset : row))
      : [...manifest.assets, asset];
    const state = (
      path: string,
      bytes: Buffer | null,
      binary = false,
    ): FileState => ({
      path,
      content: bytes?.toString(binary ? 'base64' : 'utf8') ?? null,
      ...(binary ? { encoding: 'base64' as const } : {}),
    });
    // The unchanged source is a transaction precondition, including during undo/redo.
    const guard: FileState = { path: source.path, content: source.source };
    const textureGuards = [
      ...materialInputs.dependencies.map((d) => state(d.path, d.bytes)),
      ...new Map(
        textures.map((texture) => [
          texture.path,
          state(texture.path, texture.bytes, true),
        ]),
      ).values(),
    ];
    return {
      label: `发布模型资源 ${source.recipe.name}`,
      message: 'GLB、资源清单和构建来源已作为同一事务发布。',
      before: [
        guard,
        ...referenceGuards,
        ...textureGuards,
        state(manifestPath, manifestBytes),
        state(artifactPath, oldBytes, true),
        state(settingsPath, oldSettings),
        state(provenancePath, oldProvenance),
      ],
      after: [
        guard,
        ...referenceGuards,
        ...textureGuards,
        state(manifestPath, Buffer.from(json(manifest))),
        state(artifactPath, output.bytes, true),
        state(settingsPath, Buffer.from(json(settings))),
        state(provenancePath, Buffer.from(json(provenance))),
      ],
      data: {
        resourceId,
        path: artifactPath,
        sourceHash: output.sourceHash,
        artifactHash: output.sha256,
        geometryHash: output.geometryHash,
        partCount: output.partCount,
        triangleCount: output.triangleCount,
        exportCompatibility: output.exportCompatibility,
      },
    };
  }
}
