import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { planAnimationResourceCreate } from './animation-resource-plan.ts';
import { planAnimationGlb } from './animation-glb-plan.ts';
import { rebuildAnimationImport } from './animation-import-query.ts';
import { planAnimationModel } from './animation-model-plan.ts';
import { mergeAnimationModel } from './animation-model-merge.ts';
import { MODEL_SOURCE_SAFETY_BYTES, parseModelRecipe } from '../model/model-recipe.ts';
import {
  linkAnimationMesh,
  linkAnimationNodeMesh,
} from './animation-mesh-link.ts';
import { scanAnimationReferences } from './animation-reference-scan.ts';
import { mergeAnimationSource } from './animation-source-merge.ts';
import { parseAnimationSource } from '../resource-validation/animation-source.ts';
import { mergeAnimationImportMorphs } from './animation-morph-reimport.ts';
import { ANIMATION_RESOURCE_SAFETY } from '../contracts/animation-resource-safety.ts';

/** Project-bound first import. File guards travel through the existing transaction. */
export class AnimationImportService {
  readonly root: string;
  readonly inspectorExecutable?: string;
  readonly onRead?: (path: string, bytes: Buffer | null) => void;
  constructor(
    root: string,
    inspectorExecutable?: string,
    onRead?: (path: string, bytes: Buffer | null) => void,
  ) {
    this.root = realpathSync(root);
    this.inspectorExecutable = inspectorExecutable;
    this.onRead = onRead;
  }

  #prepare(args: Record<string, unknown>, resolveSourceHash = false) {
    const fail = (path: string, message: string): never => {
      throw new ModelDocumentError('ANIMATION_IMPORT_INVALID', path, message);
    };
    const allowed = new Set([
      'sourcePath',
      'expectedSourceHash',
      'importId',
      'animationId',
      'modelId',
      'resourceId',
      'name',
      'ticksPerSecond',
      'missingNormals',
      'materialMode',
      'imageDependencies',
    ]);
    for (const key of Object.keys(args))
      if (!allowed.has(key)) fail(`/${key}`, 'Unknown import argument.');
    const string = (key: string, max = 160) => {
      const value = args[key];
      if (typeof value !== 'string' || !value.trim() || value.length > max)
        return fail(`/${key}`, 'Expected bounded nonempty string.');
      return value;
    };
    const sourcePath = string('sourcePath', 1024);
    if (!sourcePath.endsWith('.glb'))
      fail('/sourcePath', 'Expected staged GLB.');
    const expected =
      args.expectedSourceHash === undefined && resolveSourceHash
        ? undefined
        : string('expectedSourceHash');
    if (expected !== undefined && !/^[a-f0-9]{64}$/u.test(expected))
      fail('/expectedSourceHash', 'Expected SHA-256.');
    const read = (path: string): Buffer | null => {
      assertModelTransactionPaths(this.root, [path]);
      let stat;
      try {
        stat = lstatSync(join(this.root, path));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          this.onRead?.(path, null);
          return null;
        }
        throw error;
      }
      if (!stat.isFile() || stat.size > 128 * 1024 * 1024)
        return fail(path, 'Expected bounded regular file.');
      const bytes = readFileSync(join(this.root, path));
      if (bytes.length !== stat.size) fail(path, 'File changed during read.');
      this.onRead?.(path, bytes);
      return bytes;
    };
    const bytes = read(sourcePath);
    if (
      !bytes ||
      (expected !== undefined &&
        createHash('sha256').update(bytes).digest('hex') !== expected)
    )
      return fail(
        '/expectedSourceHash',
        'Staged source is missing or changed.',
      );
    if (
      !Number.isSafeInteger(args.ticksPerSecond) ||
      Number(args.ticksPerSecond) < 1 ||
      Number(args.ticksPerSecond) > 1000
    )
      fail('/ticksPerSecond', 'Expected integer tick rate in 1..1000.');
    if (
      args.missingNormals !== 'reject' &&
      args.missingNormals !== 'generate-flat'
    )
      fail('/missingNormals', 'Explicit normal conversion policy is required.');
    if (args.materialMode !== undefined && args.materialMode !== 'standard-pbr')
      fail('/materialMode', 'Unsupported material import mode.');
    const imageDependencies = new Map<string, Uint8Array>();
    const staged = new Map<string, Buffer>([[sourcePath, bytes]]);
    const dependencies = args.imageDependencies ?? [];
    if (!Array.isArray(dependencies) || dependencies.length > 256)
      return fail(
        '/imageDependencies',
        'Expected at most 256 explicit images.',
      );
    let totalBytes = 0;
    for (const dependency of dependencies) {
      if (
        !dependency ||
        typeof dependency !== 'object' ||
        Array.isArray(dependency) ||
        Object.keys(dependency).some(
          (key) => !['uri', 'path', 'expectedHash'].includes(key),
        ) ||
        typeof dependency.uri !== 'string' ||
        dependency.uri.length > 1024 ||
        typeof dependency.path !== 'string' ||
        dependency.path.length > 1024 ||
        typeof dependency.expectedHash !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(dependency.expectedHash)
      )
        return fail(
          '/imageDependencies',
          'Expected uri, project path and SHA-256.',
        );
      assertModelTransactionPaths(this.root, [dependency.uri, dependency.path]);
      if (imageDependencies.has(dependency.uri))
        fail('/imageDependencies', 'Duplicate image URI.');
      const content = read(dependency.path);
      if (
        !content ||
        createHash('sha256').update(content).digest('hex') !==
          dependency.expectedHash
      )
        return fail(
          '/imageDependencies',
          'Staged image is missing or changed.',
        );
      totalBytes += content.length;
      if (totalBytes > 128 * 1024 * 1024)
        fail('/imageDependencies', 'Image byte budget exceeded.');
      imageDependencies.set(dependency.uri, content);
      staged.set(dependency.path, content);
    }
    return {
      resolvedArgs: {
        ...args,
        expectedSourceHash: createHash('sha256').update(bytes).digest('hex'),
      },
      input: {
        snapshotVersion: '2.0.0' as const,
        bytes,
        importId: string('importId'),
        animationId: string('animationId'),
        modelId: string('modelId'),
        meshResourceId: string('resourceId'),
        name: string('name'),
        ticksPerSecond: Number(args.ticksPerSecond),
        missingNormals: args.missingNormals as 'reject' | 'generate-flat',
        ...(args.materialMode === 'standard-pbr'
          ? { materialMode: 'standard-pbr' as const }
          : {}),
        inspectorExecutable: this.inspectorExecutable,
        imageDependencies,
      },
      read,
      staged,
      fail,
    };
  }

  inspect(args: Record<string, unknown>) {
    return this.#create(args, true);
  }
  create(args: Record<string, unknown>) {
    return this.#create(args, false);
  }
  #create(args: Record<string, unknown>, resolveSourceHash: boolean) {
    const { input, read, staged, fail, resolvedArgs } = this.#prepare(
      args,
      resolveSourceHash,
    );
    const plan = planAnimationResourceCreate({ ...input, inspectSurface: resolveSourceHash }, read);
    if (plan.status !== 'prepared')
      return fail(
        '/source',
        `Import cannot be prepared: ${JSON.stringify(plan)}`,
      );
    if (plan.files.some((file) => staged.has(file.path)))
      fail('/sourcePath', 'Staged source collides with destination.');
    const guards = [...staged].map(([path, content]) => ({
      path,
      content: content.toString('base64'),
      encoding: 'base64' as const,
    }));
    return {
      label: '导入动画资源',
      message: '已创建动画源、模型及导入快照。',
      before: [
        ...guards,
        ...plan.files.map((file) => ({
          path: file.path,
          content: file.before?.toString('base64') ?? null,
          encoding: 'base64' as const,
        })),
      ],
      after: [
        ...guards,
        ...plan.files.map((file) => ({
          path: file.path,
          content: file.after.toString('base64'),
          encoding: 'base64' as const,
        })),
      ],
      data: {
        status: plan.status,
        ...(plan.surface && { surface: plan.surface }),
        modelPath: plan.modelPath,
        animationPath: plan.animationPath,
        morphResources: plan.morphResources,
        resourceId: plan.resourceId,
        descriptorPath: plan.descriptorPath,
        descriptorHash: createHash('sha256')
          .update(
            plan.files.find((file) => file.path === plan.descriptorPath)!.after,
          )
          .digest('hex'),
        dependencies: plan.dependencies,
        geometryArtifact: 'static',
        runtimeAnimation: false,
        operations: [
          { command: 'animation.import.create', input: resolvedArgs },
        ],
      } satisfies import('../contracts/commands/animation-command-results.ts').AnimationCommandResults['animation.import.inspect'],
    };
  }

  previewReimport(
    args: Record<string, unknown>,
  ): import('../contracts/commands/animation-command-results.ts').AnimationCommandResults['animation.import.preview_reimport'] {
    const {
      descriptorPath,
      expectedDescriptorHash,
      resolutions,
      ...sourceArgs
    } = args;
    const rebuilt = rebuildAnimationImport(
      this.root,
      { descriptorPath, expectedDescriptorHash },
      this.inspectorExecutable,
      this.onRead,
    );
    const previous = rebuilt.report;
    const { input, read, fail } = this.#prepare(sourceArgs);
    if (
      'parts' in previous.descriptor ||
      input.importId !== previous.descriptor.importId ||
      input.animationId !== previous.descriptor.animationId ||
      input.meshResourceId !== previous.descriptor.meshResourceId
    )
      return fail(
        '/identity',
        'Reimport must preserve import, animation and mesh resource identities; explicit part mappings are not supported here.',
      );
    if (
      resolutions !== undefined &&
      (!Array.isArray(resolutions) ||
        resolutions.length > 1000000 ||
        resolutions.some(
          (item) =>
            !item ||
            typeof item !== 'object' ||
            Array.isArray(item) ||
            Object.keys(item).some(
              (key) => !['previousId', 'sourceKey'].includes(key),
            ) ||
            typeof item.previousId !== 'string' ||
            item.previousId.length > 160 ||
            typeof item.sourceKey !== 'string' ||
            !/^[a-f0-9]{64}$/u.test(item.sourceKey),
        ))
    )
      return fail(
        '/resolutions',
        'Expected bounded explicit identity resolutions.',
      );
    const plan = planAnimationGlb({
      ...input,
      previous: previous.mapping!,
      resolutions: resolutions as
        | { previousId: string; sourceKey: string }[]
        | undefined,
    });
    const old = new Map(
      previous.mapping!.entries.map((entry) => [entry.id, entry]),
    );
    const entries = plan.identity.mapping?.entries ?? [];
    const livePath = `animations/${createHash('sha256').update(input.importId).digest('hex')}.animation.json`;
    const liveBytes = read(livePath);
    if (!liveBytes || liveBytes.length > ANIMATION_RESOURCE_SAFETY.sourceBytes)
      return fail(
        '/liveSource',
        'Missing or oversized current animation source.',
      );
    const local = parseAnimationSource(liveBytes.toString('utf8'));
    // Retain the highest compatible authoring envelope on upstream removals.
    const retainMeshVersion =
      plan.result &&
      [previous.source, local, plan.result.source].some(
        (s) => s.schemaVersion === '1.3.0',
      );
    const retainMorphVersion =
      plan.result &&
      [previous.source, local, plan.result.source].every((s) =>
        ['1.1.0', '1.2.0'].includes(s.schemaVersion),
      ) &&
      [previous.source, local, plan.result.source].some(
        (s) => s.schemaVersion === '1.2.0',
      );
    const mergeSource = (source: typeof local) =>
      retainMeshVersion
        ? parseAnimationSource(
            JSON.stringify({
              ...source,
              schemaVersion: '1.3.0',
              meshes: source.meshes ?? [],
            }),
          )
        : retainMorphVersion
          ? parseAnimationSource(
              JSON.stringify({ ...source, schemaVersion: '1.2.0' }),
            )
          : source;
    const liveMerge = plan.result
      ? mergeAnimationSource(
          mergeSource(previous.source),
          mergeSource(local),
          mergeSource(plan.result.source),
        )
      : null;
    const modelPath = `models/animation-${createHash('sha256').update(input.meshResourceId).digest('hex')}.model.json`;
    const modelBytes = read(modelPath);
    if (!modelBytes || modelBytes.length > MODEL_SOURCE_SAFETY_BYTES)
      return fail('/liveModel', 'Missing or oversized current model.');
    const localModel = parseModelRecipe(modelBytes.toString('utf8'));
    if (localModel.modelId !== input.modelId)
      return fail('/modelId', 'Model identity changed.');
    const baselineModel = planAnimationModel({
      imported: rebuilt.imported,
      modelId: input.modelId,
      name: input.name,
    });
    const incomingModel = plan.result
      ? planAnimationModel({
          imported: plan.result,
          modelId: input.modelId,
          name: input.name,
        })
      : null;
    const modelMerge =
      baselineModel.model && incomingModel?.model
        ? mergeAnimationModel(
            baselineModel.model,
            localModel,
            incomingModel.model,
          )
        : null;
    if (modelMerge?.model && liveMerge?.source) {
      for (const skin of liveMerge.source.skins)
        linkAnimationMesh(liveMerge.source, skin.id, {
          id: input.meshResourceId,
          source: JSON.stringify(modelMerge.model),
        });
      for (const binding of liveMerge.source.meshes ?? [])
        linkAnimationNodeMesh(liveMerge.source, binding.id, {
          id: input.meshResourceId,
          source: JSON.stringify(modelMerge.model),
        });
    }
    const modelText = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
    const morphMerge =
      plan.result &&
      baselineModel.model &&
      incomingModel?.model &&
      modelMerge?.model &&
      liveMerge?.source
        ? mergeAnimationImportMorphs({
            importId: input.importId,
            base: rebuilt.imported,
            incoming: plan.result,
            localSource: local,
            finalSource: liveMerge.source,
            baseModel: modelText(baselineModel.model),
            localModel: modelBytes.toString('utf8'),
            incomingModel: modelText(incomingModel.model),
            finalModel: modelText(modelMerge.model),
            read,
          })
        : null;
    const removedReferences = plan.result
      ? scanAnimationReferences(
          this.root,
          [...plan.identity.removedIds, ...(morphMerge?.removedPaths ?? [])],
          [
            livePath,
            modelPath,
            ...(morphMerge?.live.map((file) => file.path) ?? []),
          ],
        )
      : null;
    if (this.onRead)
      for (const document of removedReferences?.documents ?? []) {
        const bytes = read(document.path);
        if (
          !bytes ||
          createHash('sha256').update(bytes).digest('hex') !== document.sha256
        )
          fail(document.path, 'Reference document changed during preview.');
      }
    return {
      status: plan.result ? 'identity-matched' : 'conflict',
      descriptorPath: previous.descriptorPath,
      expectedDescriptorHash: previous.descriptorHash,
      sourceHash: createHash('sha256').update(input.bytes).digest('hex'),
      identity: plan.identity,
      retainedIds: entries
        .filter((entry) => old.has(entry.id))
        .map((entry) => entry.id),
      changedIds: entries
        .filter(
          (entry) =>
            old.has(entry.id) &&
            old.get(entry.id)!.fingerprint !== entry.fingerprint,
        )
        .map((entry) => entry.id),
      addedIds: entries
        .filter((entry) => !old.has(entry.id))
        .map((entry) => entry.id),
      source: plan.result?.source ?? null,
      liveSource: {
        path: livePath,
        hash: createHash('sha256').update(liveBytes).digest('hex'),
      },
      liveMerge,
      liveModel: {
        path: modelPath,
        hash: createHash('sha256').update(modelBytes).digest('hex'),
      },
      modelMerge,
      morphMerge,
      removedReferences,
      modelLimitations: incomingModel?.limitations ?? [],
      conversions: plan.result?.conversions ?? [],
      canApply: false,
      commitCommand: 'animation.import.reimport',
      commitGuards: {
        ...(morphMerge?.live.length
          ? {
              expectedMorphHashes: Object.fromEntries(
                morphMerge.live.map((file) => [file.path, file.hash]),
              ),
            }
          : {}),
        expectedLiveSourceHash: createHash('sha256')
          .update(liveBytes)
          .digest('hex'),
        expectedLiveModelHash: createHash('sha256')
          .update(modelBytes)
          .digest('hex'),
        expectedManifestHash: createHash('sha256')
          .update(read('assets/asset-manifest.json') ?? Buffer.alloc(0))
          .digest('hex'),
      },
      scope:
        'Animation and model three-way merges are validated together. Removed-ID and removed morph-resource references in authoring JSON are reported. Submit commitCommand with commitGuards through change.propose for full validation and native approval. Unchanged unreferenced morph resources may be removed; local expression edits conflict. Non-morph identity deletion and script-computed reference migration remain unsupported. Compatible 1.2 authoring versions are retained.',
    };
  }

  reimport(args: Record<string, unknown>) {
    const {
      expectedLiveSourceHash,
      expectedLiveModelHash,
      expectedManifestHash,
      expectedMorphHashes,
      ...previewArgs
    } = args;
    const preview = this.previewReimport(previewArgs);
    const {
      descriptorPath,
      expectedDescriptorHash,
      resolutions,
      ...sourceArgs
    } = previewArgs;
    const { input, read, staged, fail } = this.#prepare(sourceArgs);
    if (
      preview.liveSource.hash !== expectedLiveSourceHash ||
      preview.liveModel.hash !== expectedLiveModelHash
    )
      return fail(
        '/expectedLiveSourceHash',
        'Live model or animation changed; inspect reimport again.',
      );
    if (
      !preview.liveMerge?.source ||
      !preview.modelMerge?.model ||
      !preview.morphMerge?.resources ||
      !preview.removedReferences?.complete ||
      preview.removedReferences.references.length
    )
      return fail('/merge', 'Unresolved merge or reference conflicts.');
    const morphGuards = expectedMorphHashes ?? {};
    if (
      !morphGuards ||
      typeof morphGuards !== 'object' ||
      Array.isArray(morphGuards) ||
      Object.keys(morphGuards).length !== preview.morphMerge.live.length ||
      preview.morphMerge.live.some(
        (file) =>
          (morphGuards as Record<string, unknown>)[file.path] !== file.hash,
      )
    )
      return fail(
        '/expectedMorphHashes',
        'Morph resources changed or expected revisions are missing; inspect reimport again.',
      );
    if (
      preview.identity.removedIds.some((id) => !id.startsWith('morph-target:'))
    )
      return fail(
        '/removedIds',
        'Non-morph identity deletion requires complete script/reference migration; this transaction preserves node, bone, skin, clip and model identities.',
      );
    const previous = rebuildAnimationImport(
      this.root,
      { descriptorPath, expectedDescriptorHash },
      this.inspectorExecutable,
    ).report;
    const manifestBytes = read('assets/asset-manifest.json');
    if (
      !manifestBytes ||
      createHash('sha256').update(manifestBytes).digest('hex') !==
        expectedManifestHash
    )
      return fail('/expectedManifestHash', 'Asset manifest changed.');
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    if (!manifest || !Array.isArray(manifest.assets))
      return fail('/manifest', 'Invalid asset manifest.');
    const matching = manifest.assets.filter(
      (asset: { id: string }) => asset.id === input.meshResourceId,
    );
    const key = createHash('sha256').update(input.meshResourceId).digest('hex');
    const artifact = `assets/models/${key}.glb`,
      settings = `assets/import-settings/model-${key}.json`,
      provenance = `assets/provenance/model-${key}.json`;
    if (
      matching.length !== 1 ||
      matching[0].source?.path !== preview.liveModel.path ||
      matching[0].source?.modelId !== input.modelId ||
      matching[0].path !== artifact ||
      matching[0].importSettings !== settings ||
      matching[0].provenance !== provenance
    )
      return fail(
        '/resourceId',
        'Existing resource ownership does not match this import.',
      );
    const old = previous.descriptor;
    const owned = new Set([
      previous.descriptorPath,
      old.source.path,
      old.mapping.path,
      old.animation.path,
      ...old.dependencies.map((file) => file.path),
      preview.liveModel.path,
      preview.liveSource.path,
      ...preview.morphMerge.live
        .filter((file) => file.hash !== null)
        .map((file) => file.path),
      artifact,
      settings,
      provenance,
    ]);
    const filtered = Buffer.from(
      JSON.stringify({
        ...manifest,
        assets: manifest.assets.filter(
          (asset: { id: string }) => asset.id !== input.meshResourceId,
        ),
      }),
    );
    const plan = planAnimationResourceCreate(
      {
        ...input,
        previous: previous.mapping!,
        resolutions: resolutions as
          | { previousId: string; sourceKey: string }[]
          | undefined,
      },
      (path) =>
        path === 'assets/asset-manifest.json'
          ? filtered
          : owned.has(path)
            ? null
            : read(path),
      {
        model: preview.modelMerge.model,
        source: preview.liveMerge.source,
        morphs: preview.morphMerge.resources,
      },
    );
    if (plan.status !== 'prepared')
      return fail('/source', 'Reimport resource plan is unsupported.');
    const files: {
      path: string;
      before: Buffer | null;
      after: Buffer | null;
    }[] = plan.files.map((file) => ({ ...file, before: read(file.path) }));
    for (const path of owned)
      if (!files.some((file) => file.path === path))
        files.push({ path, before: read(path), after: null });
    if (files.some((file) => staged.has(file.path)))
      return fail(
        '/sourcePath',
        'Staged source overlaps reimport destinations.',
      );
    const guards = [...staged].map(([path, content]) => ({
      path,
      content: content.toString('base64'),
      encoding: 'base64' as const,
    }));
    return {
      label: '重导入动画资源',
      message: '已合并并更新动画、模型及导入快照。',
      before: [
        ...guards,
        ...files.map((file) => ({
          path: file.path,
          content: file.before?.toString('base64') ?? null,
          encoding: 'base64' as const,
        })),
      ],
      after: [
        ...guards,
        ...files.map((file) => ({
          path: file.path,
          content: file.after?.toString('base64') ?? null,
          encoding: 'base64' as const,
        })),
      ],
      data: {
        resourceId: input.meshResourceId,
        descriptorPath: plan.descriptorPath,
        descriptorHash: createHash('sha256')
          .update(
            plan.files.find((file) => file.path === plan.descriptorPath)!.after,
          )
          .digest('hex'),
        modelPath: plan.modelPath,
        animationPath: plan.animationPath,
        runtimeAnimation: false,
      },
    };
  }
}
