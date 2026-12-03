import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import {
  GLTF_IMPORTER_VERSION,
  planGltfImport,
} from './model-gltf-import-plan.ts';
import { modelDependencyPath } from './model-gltf-image.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import type { ImportIdentityMapping } from './model-import-identity.ts';
import { applyImportOverrides } from './model-import-overrides.ts';
import { importedSourceEditIds } from './model-import-structure.ts';
import { ModelInputStore } from './model-input-store.ts';
import { modelImportSettings } from './model-import-settings.ts';
import { exportImportedModelGlb } from './model-glb.ts';
import { importTextureReference } from './model-import-texture.ts';
import { planImportDuplicate } from './model-import-duplicate.ts';
import { guardModelCopyIdentity } from './model-copy-identity.ts';
import { readImportCopyOrigin } from './model-import-origin.ts';
import { queryModelResourceReferences } from './model-resource-references.ts';
import {
  prepareImportTextureSnapshot,
  readImportTextureSnapshots,
  type ImportTextureSnapshot,
} from './model-import-texture-snapshots.ts';

const hash = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const json = (value: unknown) => {
  const result = `${JSON.stringify(value, null, 2)}\n`;
  if (Buffer.byteLength(result) > 2 * 1024 * 1024)
    fail('Import metadata exceeds 2 MiB.');
  return result;
};
const semantic = /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u;
function fail(message: string): never {
  throw new ModelDocumentError('MODEL_IMPORT_INVALID', '/import', message);
}
function text(value: unknown) {
  if (typeof value !== 'string' || !value.length || value.length > 4096)
    return fail('Expected a bounded nonempty string.');
  return value;
}
function id(value: unknown) {
  const result = text(value);
  if (!semantic.test(result)) fail('Invalid semantic ID.');
  return result;
}

/** Plans project-owned import files. Registry alone commits, journals and rolls them back. */
export class ModelImportService {
  readonly root: string;
  readonly inspectorExecutable: string;
  readonly inputProjectRoot: string;
  constructor(
    root: string,
    inspectorExecutable: string,
    inputProjectRoot = root,
  ) {
    this.root = realpathSync(root);
    this.inspectorExecutable = inspectorExecutable;
    this.inputProjectRoot = realpathSync(inputProjectRoot);
  }
  private read(path: string, maximum = 128 * 1024 * 1024) {
    if (
      !path.isWellFormed() ||
      modelDependencyPath(path.split('/').map(encodeURIComponent).join('/')) !==
        path
    )
      fail('Invalid project path.');
    assertModelTransactionPaths(this.root, [path]);
    const target = join(this.root, path);
    const stat = lstatSync(target);
    if (!stat.isFile() || stat.size > maximum)
      fail('Expected a bounded regular file.');
    const bytes = readFileSync(target);
    if (bytes.length !== stat.size) fail('Source changed while reading.');
    return bytes;
  }
  private prepare(
    args: Record<string, unknown>,
    identity: Pick<
      Parameters<typeof planGltfImport>[0],
      'previous' | 'editedIds' | 'resolutions' | 'inspectSurface'
    > = {},
  ) {
    const importId = id(args.importId),
      modelId = id(args.modelId),
      resourceId = id(args.resourceId);
    if (args.sourceRef !== undefined) {
      if (args.sourcePath !== undefined || args.files !== undefined)
        fail('Use either sourceRef or selected project files, not both.');
      const staged = new ModelInputStore(this.inputProjectRoot).get(
        text(args.sourceRef),
      );
      const prepared = planGltfImport({
        importId,
        sourcePath: staged.sourcePath,
        files: staged.files,
        inspectorExecutable: this.inspectorExecutable,
        ...modelImportSettings(staged.sourcePath, args).settings,
        ...identity,
      });
      return {
        importId,
        modelId,
        resourceId,
        sourcePath: staged.sourcePath,
        files: staged.files,
        prepared,
        staged: true,
      };
    }
    const sourcePath = text(args.sourcePath);
    if (
      !Array.isArray(args.files) ||
      !args.files.length ||
      args.files.length > 256
    )
      fail('Expected at most 256 selected project files.');
    const paths = (args.files as unknown[]).map(text);
    if (!paths.includes(sourcePath) || new Set(paths).size !== paths.length)
      fail('Source must be selected once with unique dependencies.');
    const files = new Map<string, Uint8Array>();
    let total = 0;
    for (const path of paths) {
      const bytes = this.read(path, 128 * 1024 * 1024 - total);
      total += bytes.length;
      files.set(path, bytes);
    }
    const prepared = planGltfImport({
      importId,
      sourcePath,
      files,
      inspectorExecutable: this.inspectorExecutable,
      ...modelImportSettings(sourcePath, args).settings,
      ...identity,
    });
    return {
      importId,
      modelId,
      resourceId,
      sourcePath,
      files,
      prepared,
      staged: false,
    };
  }
  inspect(args: Record<string, unknown>) {
    const {
      imageSources: _images,
      importId: _importId,
      modelId: _modelId,
      resourceId: _resourceId,
      ...result
    } = this.inspectionData(args);
    return result;
  }
  /** Private binary payload for an isolated pre-import viewport, never a resource. */
  inspectionData(args: Record<string, unknown>) {
    const { prepared, importId, modelId, resourceId } = this.prepare(args, { inspectSurface: true });
    return {
      importId,
      modelId,
      resourceId,
      report: prepared.report,
      surface: prepared.surface,
      identity: prepared.identity,
      document: prepared.document,
      status: prepared.document ? 'preview' : 'blocked',
      imageSources: prepared.imageSources,
    };
  }
  query(args: Record<string, unknown>) {
    const { imageSources: _imageSources, ...result } = this.reconstruct(args);
    return result;
  }
  /** Binary sources are private preview payloads, never ordinary query/MCP data. */
  previewData(args: Record<string, unknown>) {
    const result = this.reconstruct(args);
    if (result.descriptorHash !== args.expectedDescriptorHash)
      throw new ModelDocumentError(
        'MODEL_IMPORT_PREVIEW_STALE',
        '/expectedDescriptorHash',
        'Import changed before preview.',
      );
    return result;
  }
  /** Private publication plan: all authority files become unchanged transaction guards. */
  preparePublication(args: Record<string, unknown>) {
    const current = this.previewData(args);
    const descriptorBytes = this.read(current.descriptorPath, 2 * 1024 * 1024);
    if (hash(descriptorBytes) !== current.descriptorHash)
      fail('Descriptor changed before publication.');
    const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
    const guards = [
      {
        path: current.descriptorPath,
        content: descriptorBytes.toString('base64'),
        encoding: 'base64' as const,
      },
    ];
    const overrideBytes = this.read(descriptor.overridesPath, 2 * 1024 * 1024);
    if (hash(overrideBytes) !== descriptor.overridesHash)
      fail('Overrides changed before publication.');
    const textureRecords: ImportTextureSnapshot[] =
      JSON.parse(overrideBytes.toString('utf8')).images ?? [];
    let total = 0;
    for (const file of [
      {
        projectPath: descriptor.mappingPath,
        sha256: descriptor.mappingHash,
        maximum: 2 * 1024 * 1024,
      },
      {
        projectPath: descriptor.overridesPath,
        sha256: descriptor.overridesHash,
        maximum: 2 * 1024 * 1024,
      },
      ...[...descriptor.sources, ...textureRecords].map(
        (file: { projectPath: string; sha256: string; bytes: number }) => ({
          ...file,
          maximum: 128 * 1024 * 1024,
        }),
      ),
    ]) {
      if (guards.some((guard) => guard.path === file.projectPath)) continue;
      const bytes = this.read(
        file.projectPath,
        Math.min(file.maximum, 132 * 1024 * 1024 - total),
      );
      total += bytes.length;
      if (
        hash(bytes) !== file.sha256 ||
        ('bytes' in file &&
          file.bytes !== undefined &&
          bytes.length !== file.bytes)
      )
        fail('Publication source dependency changed.');
      guards.push({
        path: file.projectPath,
        content: bytes.toString('base64'),
        encoding: 'base64',
      });
    }
    const images = new Map<
      string,
      { bytes: Buffer; mimeType: 'image/png' | 'image/jpeg' }
    >();
    for (const image of current.imageSources) {
      if (image.mimeType !== 'image/png' && image.mimeType !== 'image/jpeg')
        fail('Unsupported publication image MIME.');
      images.set(image.sha256, {
        bytes: Buffer.from(image.bytes),
        mimeType: image.mimeType,
      });
    }
    const output = exportImportedModelGlb({
      modelId: current.modelId,
      name: current.modelId,
      sourceHash: current.descriptorHash,
      document: current.document,
      images,
      inspectorExecutable: this.inspectorExecutable,
    });
    return {
      importId: current.importId,
      modelId: current.modelId,
      resourceId: current.resourceId,
      descriptorPath: current.descriptorPath,
      descriptorHash: current.descriptorHash,
      license: text(descriptor.license),
      ...(current.origin ? { origin: current.origin } : {}),
      report: current.report,
      textureSnapshots: textureRecords,
      guards,
      output,
    };
  }
  private reconstruct(args: Record<string, unknown>) {
    const importId = id(args.importId),
      base = `models/imports/${hash(importId)}`;
    const descriptorPath = `${base}/model.import.json`;
    const descriptorBytes = this.read(descriptorPath, 2 * 1024 * 1024);
    const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
    if (
      !descriptor ||
      descriptor.schemaVersion !== '1.0.0' ||
      descriptor.kind !== 'imported-mesh' ||
      ![
        'forgepilot-gltf/1',
        GLTF_IMPORTER_VERSION,
        'forgepilot-obj/1',
      ].includes(descriptor.importerVersion) ||
      descriptor.units !== 'meters' ||
      descriptor.coordinateSystem !== 'right-handed-y-up' ||
      descriptor.importId !== importId ||
      descriptor.mappingPath !== `${base}/identities.json` ||
      descriptor.overridesPath !== `${base}/overrides.json` ||
      !Array.isArray(descriptor.sources) ||
      !descriptor.sources.length ||
      descriptor.sources.length > 256
    )
      fail('Invalid import descriptor.');
    const persistedSettings = modelImportSettings(
      text(descriptor.sourcePath),
      descriptor.settings ?? {},
    );
    if (
      (descriptor.settings !== undefined &&
        descriptor.settingsHash !== persistedSettings.settingsHash) ||
      (descriptor.sourcePath.toLowerCase().endsWith('.obj') &&
        (descriptor.importerVersion !== 'forgepilot-obj/1' ||
          descriptor.settingsHash !== persistedSettings.settingsHash))
    )
      fail('Import settings integrity mismatch.');
    id(descriptor.modelId);
    id(descriptor.resourceId);
    const origin = readImportCopyOrigin(descriptor.origin, importId);
    const mappingBytes = this.read(descriptor.mappingPath, 2 * 1024 * 1024);
    const overrideBytes = this.read(descriptor.overridesPath, 2 * 1024 * 1024);
    if (
      hash(mappingBytes) !== descriptor.mappingHash ||
      hash(overrideBytes) !== descriptor.overridesHash
    )
      fail('Import mapping or overrides changed outside a transaction.');
    const overrides = JSON.parse(overrideBytes.toString('utf8'));
    if (
      overrides?.schemaVersion !== '1.0.0' ||
      overrides.importId !== importId ||
      !Array.isArray(overrides.operations)
    )
      fail('Invalid imported-model override document.');
    const files = new Map<string, Uint8Array>();
    let total = 0;
    for (const file of descriptor.sources) {
      if (
        !file ||
        typeof file.path !== 'string' ||
        file.projectPath !== `${base}/source/${file.path}` ||
        files.has(file.path)
      )
        fail('Invalid or duplicate owned source path.');
      const bytes = this.read(file.projectPath, 128 * 1024 * 1024 - total);
      total += bytes.length;
      if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
        fail('Owned source snapshot integrity mismatch.');
      files.set(file.path, bytes);
    }
    const prepared = planGltfImport({
      importId,
      sourcePath: text(descriptor.sourcePath),
      files,
      inspectorExecutable: this.inspectorExecutable,
      ...persistedSettings.settings,
      standardPbr: descriptor.importerVersion === GLTF_IMPORTER_VERSION,
      previous: JSON.parse(
        mappingBytes.toString('utf8'),
      ) as ImportIdentityMapping,
    });
    if (
      prepared.report.snapshotHash !== descriptor.snapshotHash ||
      prepared.report.sourceHash !== descriptor.sourceHash ||
      !prepared.document
    )
      fail('Persisted import cannot be reconstructed faithfully.');
    if (
      hash(this.read(descriptorPath, 2 * 1024 * 1024)) !== hash(descriptorBytes)
    )
      fail('Import descriptor changed during reconstruction.');
    const textures = readImportTextureSnapshots(
      overrides.images,
      base,
      (path, maximum) => this.read(path, maximum),
      this.inspectorExecutable,
      {
        count: files.size,
        bytes: total,
        decodedBytes: prepared.imageSources.reduce(
          (sum, image) => sum + image.decodedBytes,
          0,
        ),
      },
    );
    return {
      status: 'imported-unpublished',
      descriptorPath,
      descriptorHash: hash(descriptorBytes),
      importId,
      modelId: descriptor.modelId,
      resourceId: descriptor.resourceId,
      report: prepared.report,
      ...(origin ? { origin } : {}),
      document: applyImportOverrides(
        prepared.document,
        overrides.operations,
        textures.bindings,
      ),
      mapping: prepared.identity.mapping,
      imageSources: [
        ...prepared.imageSources,
        ...textures.images.map((image, index) => ({
          ...image,
          adapterImageIndex: prepared.imageSources.length + index,
        })),
      ],
    };
  }
  duplicate(args: Record<string, unknown>) {
    const source = this.reconstruct({ importId: args.sourceImportId });
    if (source.descriptorHash !== args.expectedDescriptorHash)
      fail('Import descriptor changed before copy.');
    const input = {
      sourceImportId: id(args.sourceImportId),
      expectedDescriptorHash: text(args.expectedDescriptorHash),
      importId: id(args.importId),
      modelId: id(args.modelId),
      resourceId: id(args.resourceId),
    };
    const read = (path: string, maximum: number) => this.read(path, maximum);
    const guards = guardModelCopyIdentity(this.root, input, read);
    const planned = planImportDuplicate(input, read);
    assertModelTransactionPaths(
      this.root,
      planned.after.map((file) => file.path),
    );
    const base = `models/imports/${hash(input.importId)}`;
    assertModelTransactionPaths(this.root, [base]);
    if (existsSync(join(this.root, base)))
      fail('Copy destination is already occupied.');
    // Metadata guards protect existing owners; ChangeSet's project fingerprint also
    // refuses new owners created after proposal, before approved bytes are applied.
    const merge = (states: typeof planned.before) => {
      const result = new Map(states.map((file) => [file.path, file]));
      for (const guard of guards) {
        const prior = result.get(guard.path);
        if (prior && prior.content !== guard.content)
          fail('Identity metadata changed during copy.');
        result.set(guard.path, guard);
      }
      return [...result.values()];
    };
    return {
      ...planned,
      before: merge(planned.before),
      after: merge(planned.after),
      label: '创建导入模型独立副本',
      message: '已复制模型源、覆盖层和贴图快照；原模型保持不变，副本尚未发布。',
    };
  }
  edit(args: Record<string, unknown>) {
    const current = this.reconstruct({ importId: args.importId });
    if (args.expectedDescriptorHash !== current.descriptorHash)
      fail('Import descriptor changed since inspection.');
    if (
      !Array.isArray(args.operations) ||
      !args.operations.length ||
      args.operations.length > 128
    )
      fail('Expected 1 to 128 edit operations.');
    const descriptorBytes = this.read(current.descriptorPath, 2 * 1024 * 1024);
    if (hash(descriptorBytes) !== current.descriptorHash)
      fail('Descriptor changed during edit preparation.');
    const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
    const overrideBytes = this.read(descriptor.overridesPath, 2 * 1024 * 1024);
    const mappingBytes = this.read(descriptor.mappingPath, 2 * 1024 * 1024);
    if (
      hash(overrideBytes) !== descriptor.overridesHash ||
      hash(mappingBytes) !== descriptor.mappingHash
    )
      fail('Edit dependencies changed during preparation.');
    const overrides = JSON.parse(overrideBytes.toString('utf8'));
    const base = `models/imports/${hash(current.importId)}`;
    const originalTextureRecords: ImportTextureSnapshot[] =
      overrides.images ?? [];
    const textureRecords = [...originalTextureRecords];
    const newImages = new Map<string, Buffer>();
    const inputGuards = new Map<
      string,
      { path: string; content: string; encoding: 'base64' }
    >();
    for (const operation of args.operations) {
      if (operation?.kind !== 'material.texture' || operation.value === null)
        continue;
      const reference = importTextureReference(operation.value);
      if (
        textureRecords.some(
          (record) =>
            record.resourceId === reference.resourceId &&
            record.sha256 === reference.sha256,
        )
      )
        continue;
      if (textureRecords.length + descriptor.sources.length >= 256)
        fail('Combined texture file budget exceeded.');
      const prepared = prepareImportTextureSnapshot(
        reference,
        base,
        (path, maximum) => this.read(path, maximum),
        this.inspectorExecutable,
        128 * 1024 * 1024 -
          descriptor.sources.reduce(
            (sum: number, file: { bytes: number }) => sum + file.bytes,
            0,
          ) -
          textureRecords.reduce((sum, record) => sum + record.bytes, 0),
      );
      if (
        !originalTextureRecords.some(
          (record) => record.projectPath === prepared.record.projectPath,
        )
      ) {
        if (existsSync(join(this.root, prepared.record.projectPath)))
          fail('New texture snapshot destination is occupied.');
        newImages.set(prepared.record.projectPath, prepared.bytes);
      }
      textureRecords.push(prepared.record);
      for (const guard of prepared.guards) {
        const previous = inputGuards.get(guard.path);
        if (previous && previous.content !== guard.content)
          fail('Texture inputs changed during edit preparation.');
        inputGuards.set(guard.path, guard);
      }
    }
    const textures = readImportTextureSnapshots(
      textureRecords,
      base,
      (path, maximum) => newImages.get(path) ?? this.read(path, maximum),
      this.inspectorExecutable,
      {
        count: descriptor.sources.length,
        bytes: descriptor.sources.reduce(
          (sum: number, file: { bytes: number }) => sum + file.bytes,
          0,
        ),
        decodedBytes: current.imageSources
          .slice(0, current.imageSources.length - originalTextureRecords.length)
          .reduce((sum, image) => sum + image.decodedBytes, 0),
      },
    );
    const document = applyImportOverrides(
      current.document,
      args.operations,
      textures.bindings,
    );
    if (textureRecords.length) overrides.images = textureRecords;
    overrides.operations.push(...args.operations);
    if (overrides.operations.length > 1024)
      fail('Override history exceeds 1024 operations.');
    const nextOverrides = json(overrides);
    descriptor.overridesHash = hash(nextOverrides);
    const nextDescriptor = json(descriptor);
    const guards = [
      {
        path: descriptor.mappingPath as string,
        content: mappingBytes.toString('base64'),
        encoding: 'base64' as const,
      },
    ];
    guards.push(...inputGuards.values());
    for (const file of descriptor.sources) {
      const bytes = this.read(file.projectPath);
      if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
        fail('Source changed during edit preparation.');
      guards.push({
        path: file.projectPath,
        content: bytes.toString('base64'),
        encoding: 'base64',
      });
    }
    for (const record of originalTextureRecords) {
      if (guards.some((guard) => guard.path === record.projectPath)) continue;
      const bytes = this.read(record.projectPath);
      if (hash(bytes) !== record.sha256 || bytes.length !== record.bytes)
        fail('Texture changed during edit preparation.');
      guards.push({
        path: record.projectPath,
        content: bytes.toString('base64'),
        encoding: 'base64',
      });
    }
    return {
      label: `编辑导入模型 ${current.modelId}`,
      message: '已保存导入模型覆盖层；原始网格字节保持不变。',
      before: [
        ...guards,
        ...[...newImages.keys()].map((path) => ({
          path,
          content: null,
          encoding: 'base64' as const,
        })),
        {
          path: current.descriptorPath,
          content: descriptorBytes.toString('utf8'),
        },
        {
          path: descriptor.overridesPath as string,
          content: overrideBytes.toString('utf8'),
        },
      ],
      after: [
        ...guards,
        ...[...newImages].map(([path, bytes]) => ({
          path,
          content: bytes.toString('base64'),
          encoding: 'base64' as const,
        })),
        { path: current.descriptorPath, content: nextDescriptor },
        { path: descriptor.overridesPath as string, content: nextOverrides },
      ],
      data: {
        importId: current.importId,
        descriptorHash: hash(nextDescriptor),
        document,
        status: 'imported-unpublished',
      },
    };
  }
  private prepareReimport(args: Record<string, unknown>, inspectSurface = false) {
    const current = this.query({ importId: args.importId });
    if (args.expectedDescriptorHash !== current.descriptorHash)
      fail('Import descriptor changed before reimport.');
    const descriptorBytes = this.read(current.descriptorPath, 2 * 1024 * 1024);
    if (hash(descriptorBytes) !== current.descriptorHash)
      fail('Descriptor changed during reimport.');
    const descriptor = JSON.parse(descriptorBytes.toString('utf8'));
    const mappingBytes = this.read(descriptor.mappingPath, 2 * 1024 * 1024),
      overrideBytes = this.read(descriptor.overridesPath, 2 * 1024 * 1024);
    if (
      hash(mappingBytes) !== descriptor.mappingHash ||
      hash(overrideBytes) !== descriptor.overridesHash
    )
      fail('Reimport metadata integrity mismatch.');
    const overrides = JSON.parse(overrideBytes.toString('utf8'));
    const resolutions: { previousId: string; sourceKey: string }[] = [];
    if (args.resolutions !== undefined) {
      if (!Array.isArray(args.resolutions) || args.resolutions.length > 266)
        fail('Invalid identity resolutions.');
      for (const resolution of args.resolutions as Record<string, unknown>[]) {
        if (!resolution || typeof resolution !== 'object')
          fail('Invalid identity resolution.');
        resolutions.push({
          previousId: id(resolution.previousId),
          sourceKey: text(resolution.sourceKey),
        });
      }
    }
    const staged = this.prepare(
      {
        ...descriptor.settings,
        ...args,
        modelId: current.modelId,
        resourceId: current.resourceId,
      },
      {
        previous: current.mapping!,
        inspectSurface,
        editedIds: importedSourceEditIds(
          overrides.operations,
          current.mapping!.entries.map((entry) => entry.id),
        ),
        resolutions,
      },
    );
    const { prepared, files } = staged;
    const base = `models/imports/${hash(current.importId)}`;
    if ([...files.keys()].some((path) => path.startsWith(`${base}/`)))
      fail('Reimport staging must be separate from owned import files.');
    const textures = readImportTextureSnapshots(
      overrides.images,
      base,
      (path, maximum) => this.read(path, maximum),
      this.inspectorExecutable,
      {
        count: files.size,
        bytes: [...files.values()].reduce(
          (sum, bytes) => sum + bytes.length,
          0,
        ),
        decodedBytes: prepared.imageSources.reduce(
          (sum, image) => sum + image.decodedBytes,
          0,
        ),
      },
    );
    const document = prepared.document
      ? applyImportOverrides(
          prepared.document,
          overrides.operations,
          textures.bindings,
        )
      : null;
    const data = {
      importId: current.importId,
      expectedDescriptorHash: current.descriptorHash,
      report: prepared.report,
      identity: prepared.identity,
      affectedReferences: queryModelResourceReferences(this.root, {
        resourceId: current.resourceId,
      }),
      document,
      status: document ? 'ready-to-reimport' : 'conflict',
    };
    return {
      current,
      descriptor,
      descriptorBytes,
      mappingBytes,
      overrideBytes,
      staged,
      prepared,
      files,
      base,
      textures,
      document,
      data,
    };
  }
  /** Private worker payload. Ordinary reimport queries never expose source bytes. */
  reimportPreviewData(args: Record<string, unknown>) {
    const { current, prepared, textures, data } = this.prepareReimport(args, true);
    return {
      ...data,
      surface: prepared.surface,
      modelId: current.modelId,
      resourceId: current.resourceId,
      previousMapping: current.mapping,
      imageSources: [
        ...prepared.imageSources,
        ...textures.images.map((image, index) => ({
          ...image,
          adapterImageIndex: prepared.imageSources.length + index,
        })),
      ],
    };
  }
  reimport(args: Record<string, unknown>, preview = false) {
    const {
      current,
      descriptor,
      descriptorBytes,
      mappingBytes,
      overrideBytes,
      staged,
      prepared,
      files,
      base,
      textures,
      document,
      data,
    } = this.prepareReimport(args);
    if (preview)
      return {
        label: '预览重导入',
        message: '未修改项目文件。',
        before: [],
        after: [],
        data,
      };
    if (!document || !prepared.identity.mapping)
      fail(
        'Resolve reimport compatibility or identity conflicts before applying.',
      );
    if (args.expectedSnapshotHash !== prepared.report.snapshotHash)
      fail('Reimport source snapshot changed after preview.');
    if (
      (prepared.report.format === 'obj' ||
        prepared.report.settings.materialPolicy !== undefined ||
        args.expectedSettingsHash !== undefined) &&
      args.expectedSettingsHash !== prepared.report.settingsHash
    )
      fail('Reimport settings changed after preview.');
    type State = { path: string; content: string | null; encoding?: 'base64' };
    const before = new Map<string, State>(),
      after = new Map<string, State>();
    const put = (
      path: string,
      prior: Uint8Array | null,
      next: Uint8Array | null,
    ) => {
      before.set(path, {
        path,
        content: prior ? Buffer.from(prior).toString('base64') : null,
        encoding: 'base64',
      });
      after.set(path, {
        path,
        content: next ? Buffer.from(next).toString('base64') : null,
        encoding: 'base64',
      });
    };
    for (const file of descriptor.sources) {
      const bytes = this.read(file.projectPath);
      if (bytes.length !== file.bytes || hash(bytes) !== file.sha256)
        fail('Owned snapshot changed during reimport.');
      put(file.projectPath, bytes, null);
    }
    const copies = prepared.report.dependencies.map((file) => ({
      ...file,
      projectPath: `${base}/source/${file.path}`,
    }));
    for (const record of textures.records) {
      const bytes = this.read(record.projectPath);
      if (hash(bytes) !== record.sha256 || bytes.length !== record.bytes)
        fail('Texture changed during reimport.');
      put(record.projectPath, bytes, bytes);
    }
    assertModelTransactionPaths(
      this.root,
      copies.map((file) => file.projectPath),
    );
    for (const file of copies) {
      if (!before.has(file.projectPath)) {
        if (existsSync(join(this.root, file.projectPath)))
          fail('New snapshot destination is occupied.');
        put(file.projectPath, null, files.get(file.path)!);
      } else
        after.set(file.projectPath, {
          path: file.projectPath,
          content: Buffer.from(files.get(file.path)!).toString('base64'),
          encoding: 'base64',
        });
      if (!staged.staged)
        put(file.path, files.get(file.path)!, files.get(file.path)!);
    }
    const mapping = Buffer.from(json(prepared.identity.mapping));
    descriptor.sourcePath = staged.sourcePath;
    descriptor.sourceHash = prepared.report.sourceHash;
    descriptor.snapshotHash = prepared.report.snapshotHash;
    descriptor.sources = copies;
    descriptor.mappingHash = hash(mapping);
    descriptor.compatibilityReport = prepared.report;
    descriptor.settings = prepared.report.settings;
    descriptor.settingsHash = prepared.report.settingsHash;
    descriptor.importerVersion =
      prepared.report.format === 'obj'
        ? 'forgepilot-obj/1'
        : GLTF_IMPORTER_VERSION;
    put(descriptor.mappingPath, mappingBytes, mapping);
    put(descriptor.overridesPath, overrideBytes, overrideBytes);
    put(current.descriptorPath, descriptorBytes, Buffer.from(json(descriptor)));
    return {
      label: `重导入模型 ${current.modelId}`,
      message: '已原子替换模型源快照并保留无冲突编辑覆盖。',
      before: [...before.values()],
      after: [...after.values()],
      data,
    };
  }
  create(args: Record<string, unknown>) {
    const {
      importId,
      modelId,
      resourceId,
      sourcePath,
      files,
      prepared,
      staged,
    } = this.prepare(args);
    if (args.expectedSnapshotHash !== prepared.report.snapshotHash)
      fail('Import snapshot changed since inspection.');
    if (
      (prepared.report.format === 'obj' ||
        prepared.report.settings.materialPolicy !== undefined ||
        args.expectedSettingsHash !== undefined) &&
      args.expectedSettingsHash !== prepared.report.settingsHash
    )
      fail('Import settings changed since inspection.');
    if (!prepared.document || !prepared.identity.mapping)
      fail('Resolve compatibility or identity conflicts before import.');
    const license = text(args.license);
    const base = `models/imports/${hash(importId)}`;
    const descriptorPath = `${base}/model.import.json`;
    const mappingPath = `${base}/identities.json`,
      overridesPath = `${base}/overrides.json`;
    const mapping = json(prepared.identity.mapping);
    const overrides = json({
      schemaVersion: '1.0.0',
      importId,
      operations: [],
    });
    const copies = prepared.report.dependencies.map((file) => ({
      ...file,
      projectPath: `${base}/source/${file.path}`,
    }));
    const descriptor = json({
      schemaVersion: '1.0.0',
      kind: 'imported-mesh',
      importerVersion:
        prepared.report.format === 'obj'
          ? 'forgepilot-obj/1'
          : GLTF_IMPORTER_VERSION,
      settings: prepared.report.settings,
      settingsHash: prepared.report.settingsHash,
      importId,
      modelId,
      resourceId,
      sourcePath,
      sourceHash: prepared.report.sourceHash,
      snapshotHash: prepared.report.snapshotHash,
      sources: copies,
      units: 'meters',
      coordinateSystem: 'right-handed-y-up',
      mappingPath,
      mappingHash: hash(mapping),
      overridesPath,
      overridesHash: hash(overrides),
      license,
      compatibilityReport: prepared.report,
      publicationStatus: 'unpublished',
    });
    const writes = [
      { path: descriptorPath, content: descriptor },
      { path: mappingPath, content: mapping },
      { path: overridesPath, content: overrides },
      ...copies.map((file) => ({
        path: file.projectPath,
        content: Buffer.from(files.get(file.path)!).toString('base64'),
        encoding: 'base64' as const,
      })),
    ];
    assertModelTransactionPaths(
      this.root,
      writes.map((file) => file.path),
    );
    if (writes.some((file) => existsSync(join(this.root, file.path))))
      fail('Import already exists or destination is occupied.');
    const guards = (staged ? [] : prepared.report.dependencies).map((file) => ({
      path: file.path,
      content: Buffer.from(files.get(file.path)!).toString('base64'),
      encoding: 'base64' as const,
    }));
    if (guards.some((guard) => writes.some((file) => file.path === guard.path)))
      fail('Source overlaps import destination.');
    return {
      label: `导入模型 ${modelId}`,
      message: '已保存模型源快照与身份映射；尚未发布运行时资源。',
      before: [
        ...guards,
        ...writes.map((file) => ({ path: file.path, content: null })),
      ],
      after: [...guards, ...writes],
      data: {
        importId,
        modelId,
        resourceId,
        descriptorPath,
        snapshotHash: prepared.report.snapshotHash,
        status: 'imported-unpublished',
      },
    };
  }
}
