import { createHash } from 'node:crypto';
import { inspectModelSurface } from '../model/model-surface-inspection.ts';
import { prepareAnimationImportSnapshot } from './animation-import-snapshot.ts';
import { planAnimationModel } from './animation-model-plan.ts';
import { exportModelGlb } from '../model/model-glb.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { animationProjectDependencies } from './animation-project-dependencies.ts';
import { parseModelRecipe } from '../model/model-recipe.ts';
import { serializeModelRecipe } from '../model/model-source-serialization.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { parseAnimationMorph } from './animation-morph-parser.ts';
import { linkAnimationModel } from './animation-mesh-link.ts';
import { animationMorphAddress } from './animation-morph-reimport.ts';
import { parseMaterialSource, resolveMaterialSources } from '../model/material-source.ts';

const hash = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const json = (value: unknown) =>
  Buffer.from(`${JSON.stringify(value, null, 2)}\n`);

/** First-import transaction candidate; registry must lock, recheck, apply and journal it. */
export function planAnimationResourceCreate(
  input: Parameters<typeof prepareAnimationImportSnapshot>[0] & {
    modelId: string;
    name: string;
    inspectSurface?: boolean;
  },
  read: (path: string) => Buffer | null,
  merged?: {
    model: import('../model/model-types.ts').ModelRecipe;
    source: import('../contracts/animation-source.ts').AnimationSource;
    morphs?: Record<string, import('./animation-morph.ts').AnimationMorphSet>;
  },
) {
  const fail = (path: string, message: string): never => {
    throw new ModelDocumentError(
      'ANIMATION_RESOURCE_PLAN_INVALID',
      path,
      message,
    );
  };
  const prepared = prepareAnimationImportSnapshot(input);
  if (!prepared.bundle || !prepared.plan.result)
    return {
      status: 'conflict' as const,
      identity: prepared.plan.identity,
      files: [],
    };
  const imported = prepared.plan.result;
  const modelPlan = planAnimationModel({
    imported,
    modelId: input.modelId,
    name: input.name,
  });
  if (!modelPlan.model)
    return {
      status: 'unsupported' as const,
      limitations: modelPlan.limitations,
      files: [],
    };
  const resourceIds = new Set(
    [...imported.source.skins, ...(imported.source.meshes ?? [])].map(
      (skin) => skin.meshResourceId,
    ),
  );
  if (resourceIds.size !== 1)
    return fail(
      '/meshResourceId',
      'Create currently requires one model resource for all imported skins.',
    );
  const resourceId = [...resourceIds][0];
  const manifestPath = 'assets/asset-manifest.json';
  const manifestBytes = read(manifestPath);
  if (!manifestBytes || manifestBytes.length > 4 * 1024 * 1024)
    return fail(manifestPath, 'Missing or oversized asset manifest.');
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as {
    schemaVersion: string;
    assets: Record<string, unknown>[];
  };
  if (
    manifest.schemaVersion !== '1.0.0' ||
    !Array.isArray(manifest.assets) ||
    manifest.assets.length > 50000 ||
    manifest.assets.some((asset) => !asset || typeof asset.id !== 'string') ||
    new Set(manifest.assets.map((asset) => asset.id)).size !==
      manifest.assets.length
  )
    fail(manifestPath, 'Invalid manifest or duplicate asset identity.');
  if (manifest.assets.some((asset) => asset.id === resourceId))
    fail(
      '/resourceId',
      'Resource already exists; first import cannot overwrite it.',
    );
  const key = hash(resourceId);
  const modelPath = `models/animation-${key}.model.json`;
  const animationPath = `animations/${hash(input.importId)}.animation.json`;
  const finalModel = merged
    ? parseModelRecipe(JSON.stringify(merged.model))
    : modelPlan.model;
  const finalSource = merged
    ? parseAnimationSource(JSON.stringify(merged.source))
    : imported.source;
  if (
    finalModel.modelId !== input.modelId ||
    finalSource.animationId !== input.animationId
  )
    fail('/identity', 'Merged source identity differs from import.');
  const modelText = serializeModelRecipe(finalModel);
  const modelBytes = Buffer.from(modelText);
  const materialIds = [
    ...new Set(
      finalModel.materials.flatMap((slot) =>
        slot.sourceMaterialId ? [slot.sourceMaterialId] : [],
      ),
    ),
  ].sort();
  if (materialIds.length > 256)
    fail('/materials', 'Material dependency count exceeds budget.');
  let materialBytes = 0;
  const materialInputs = materialIds.map((resourceId) => {
    const asset = manifest.assets.find((asset) => asset.id === resourceId);
    if (
      !asset ||
      asset.kind !== 'material' ||
      asset.status !== 'ready' ||
      asset.mime !== 'application/json' ||
      typeof asset.path !== 'string' ||
      !asset.path.startsWith('assets/materials/') ||
      !asset.path.endsWith('.material.json') ||
      /[\\:]/.test(asset.path) ||
      asset.path
        .split('/')
        .some((part) => !part || part === '.' || part === '..') ||
      !Number.isSafeInteger(asset.bytes) ||
      Number(asset.bytes) < 1 ||
      Number(asset.bytes) > 1_000_000 ||
      typeof asset.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(asset.sha256)
    )
      return fail(
        '/materials',
        `Missing or invalid registered material: ${resourceId}`,
      );
    const bytes = read(asset.path);
    if (!bytes || bytes.length !== asset.bytes || hash(bytes) !== asset.sha256)
      return fail(asset.path, 'Registered material bytes changed.');
    materialBytes += bytes.length;
    if (materialBytes > 16_000_000)
      fail('/materials', 'Material byte budget exceeded.');
    const source = bytes.toString('utf8');
    if (parseMaterialSource(source).materialId !== resourceId)
      fail(asset.path, 'Material identity differs from registration.');
    return {
      resourceId,
      path: asset.path,
      sha256: asset.sha256,
      bytes,
      source,
    };
  });
  const materialSources = new Map(
    materialInputs.map((material) => [material.resourceId, material.source]),
  );
  const resolvedModel = resolveMaterialSources(finalModel, materialSources);
  const materialDependencies = materialInputs.map(
    ({ resourceId, path, sha256 }) => ({ resourceId, path, sha256 }),
  );
  const importedTextures = modelPlan.imageResources.map(
    ({ asset, content }) => ({
      resourceId: asset.id,
      path: asset.path,
      sha256: asset.sha256,
      mimeType: asset.mime as 'image/png' | 'image/jpeg',
      bytes: content,
    }),
  );
  const wanted = new Set(
    resolvedModel.materials.flatMap((material) =>
      [
        material.baseColorTexture,
        material.emissiveTexture,
        material.normalTexture,
        material.metallicRoughnessTexture,
        material.occlusionTexture,
      ].flatMap((reference) => (reference ? [reference.resourceId] : [])),
    ),
  );
  if (wanted.size > 256)
    fail('/images', 'Texture dependency count exceeds budget.');
  const externalTextures: typeof importedTextures = [];
  let totalTextureBytes = 0;
  const textures = [...wanted].sort().map((resourceId) => {
    const imported = importedTextures.find(
      (texture) => texture.resourceId === resourceId,
    );
    if (imported) {
      totalTextureBytes += imported.bytes.length;
      return imported;
    }
    const asset = manifest.assets.find((asset) => asset.id === resourceId);
    if (
      !asset ||
      asset.kind !== 'image' ||
      asset.status !== 'ready' ||
      typeof asset.path !== 'string' ||
      !asset.path.startsWith('assets/images/') ||
      (asset.mime !== 'image/png' && asset.mime !== 'image/jpeg') ||
      typeof asset.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(asset.sha256) ||
      !Number.isSafeInteger(asset.bytes) ||
      Number(asset.bytes) < 1 ||
      Number(asset.bytes) > 128 * 1024 * 1024
    )
      return fail(
        '/images',
        `Missing or invalid registered image: ${resourceId}`,
      );
    const bytes = read(asset.path);
    if (!bytes || bytes.length !== asset.bytes || hash(bytes) !== asset.sha256)
      return fail(asset.path, 'Registered texture bytes changed.');
    totalTextureBytes += bytes.length;
    if (totalTextureBytes > 128 * 1024 * 1024)
      fail('/images', 'Texture byte budget exceeded.');
    const texture = {
      resourceId,
      path: asset.path,
      sha256: asset.sha256,
      mimeType: asset.mime as 'image/png' | 'image/jpeg',
      bytes,
    };
    externalTextures.push(texture);
    return texture;
  });
  if (totalTextureBytes > 128 * 1024 * 1024)
    fail('/images', 'Texture byte budget exceeded.');
  if (textures.length && !input.inspectorExecutable)
    fail('/images', 'Configured image inspector is required.');
  const output = exportModelGlb(
    modelText,
    textures.length
      ? {
          inspectorExecutable: input.inspectorExecutable!,
          images: new Map(
            textures.map((texture) => [
              texture.resourceId,
              { bytes: texture.bytes, mimeType: texture.mimeType },
            ]),
          ),
        }
      : undefined,
    materialSources,
    { includeSourceVertexIds: true },
  );
  const textureDependencies = textures.map(
    ({ bytes: _bytes, ...texture }) => texture,
  );
  const artifactPath = `assets/models/${key}.glb`,
    settingsPath = `assets/import-settings/model-${key}.json`,
    provenancePath = `assets/provenance/model-${key}.json`;
  const settings = {
    schemaVersion: '1.0.0',
    resourceId,
    sourcePath: modelPath,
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
    sourcePath: modelPath,
    sourceHash: output.sourceHash,
    artifactHash: output.sha256,
    exporterVersion: output.exporterVersion,
    license: 'unspecified',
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
      schemaVersion: finalModel.schemaVersion,
      path: modelPath,
      modelId: output.modelId,
      sourceHash: output.sourceHash,
    },
    importSettings: settingsPath,
    provenance: provenancePath,
    importSettingsSha256: hash(json(settings)),
    provenanceSha256: hash(json(provenance)),
  };
  const files: { path: string; before: Buffer | null; after: Buffer }[] = [];
  const add = (path: string, after: Buffer, shared = false) => {
    const before = read(path);
    if (before && (!shared || !before.equals(after)))
      fail(path, 'Import destination is occupied or changed.');
    if (files.some((file) => file.path === path))
      fail(path, 'Duplicate transaction destination.');
    files.push({ path, before, after: Buffer.from(after) });
  };
  for (const file of prepared.bundle.files) add(file.path, file.content);
  for (const material of materialInputs)
    add(material.path, material.bytes, true);
  for (const texture of externalTextures)
    add(texture.path, texture.bytes, true);
  for (const image of modelPlan.imageResources) {
    const prior = manifest.assets.find((asset) => asset.id === image.asset.id);
    if (
      prior &&
      (prior.kind !== 'image' ||
        prior.status !== 'ready' ||
        prior.path !== image.asset.path ||
        prior.sha256 !== image.asset.sha256 ||
        prior.bytes !== image.asset.bytes ||
        prior.mime !== image.asset.mime)
    )
      fail('/images', 'Shared image identity has conflicting metadata.');
    if (
      manifest.assets.some(
        (asset) =>
          asset.id !== image.asset.id && asset.path === image.asset.path,
      )
    )
      fail('/images', 'Image destination belongs to another asset.');
    add(image.asset.path, image.content, !!prior);
    if (!prior) manifest.assets.push(image.asset);
  }
  if (manifest.assets.some((asset) => asset.path === artifactPath))
    fail(artifactPath, 'Model destination belongs to another asset.');
  add(modelPath, modelBytes);
  add(animationPath, json(finalSource));
  const morphLinks = imported.morphs.size ? linkAnimationModel(finalSource,
    { id: resourceId, source: modelText }, {
      skins: finalSource.skins.filter(skin => imported.morphs.has(skin.id)).map(skin => skin.id),
      nodes: (finalSource.meshes ?? []).filter(binding => imported.morphs.has(binding.id)).map(binding => binding.id),
    }) : undefined;
  const morphResources = [...imported.morphs].map(([skinId, morph]) => {
    const skinned = finalSource.skins.find((s) => s.id === skinId);
    const skin = skinned ?? finalSource.meshes?.find((s) => s.id === skinId);
    if (!skin)
      return fail('/morphs', 'Morph mesh binding is absent from final source.');
    const vertices = (skinned ? morphLinks!.skins : morphLinks!.nodes).get(skinId)!;
    const { id, path } = animationMorphAddress(input.importId, skinId);
    const expression = merged?.morphs?.[skinId] ?? morph;
    const resource = parseAnimationMorph(
      JSON.stringify({
        schemaVersion: '1.0.0',
        id,
        animationId: finalSource.animationId,
        meshResourceId: resourceId,
        meshPartId: skin.meshPartId,
        meshSourceHash: output.sourceHash,
        targets: expression.targets,
        tracks: expression.tracks,
      }),
      finalSource,
      {
        resourceId,
        partId: skin.meshPartId,
        sourceHash: output.sourceHash,
        vertexIds: [...vertices.keys()],
      },
    );
    const bytes = json(resource);
    add(path, bytes);
    return {
      id,
      path,
      sha256: hash(bytes),
      ...(skinned ? { skinId } : { meshBindingId: skinId }),
      meshResourceId: resourceId,
      meshPartId: skin.meshPartId,
    };
  });
  add(artifactPath, output.bytes);
  add(settingsPath, json(settings));
  add(provenancePath, json(provenance));
  manifest.assets.push(asset);
  const nextManifest = json(manifest);
  if (nextManifest.length > 4 * 1024 * 1024)
    fail(manifestPath, 'Updated manifest exceeds budget.');
  files.push({
    path: manifestPath,
    before: manifestBytes,
    after: nextManifest,
  });
  const candidates = new Map(files.map((file) => [file.path, file.after]));
  const dependencies = animationProjectDependencies(finalSource, (path) => {
    const bytes = candidates.get(path) ?? read(path);
    return bytes
      ? { path, source: bytes.toString('utf8'), hash: hash(bytes) }
      : null;
  });
  return {
    status: 'prepared' as const,
    ...(input.inspectSurface && { surface: inspectModelSurface(imported.renderMeshes.values()) }),
    files,
    modelPath,
    animationPath,
    morphResources,
    resourceId,
    asset,
    dependencies,
    descriptorPath: prepared.bundle.descriptorPath,
  };
}
