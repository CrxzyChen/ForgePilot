import type { MaterialSource } from '../contracts/material-source.ts';
import type { LibrarySourceInput } from '../contracts/library-operations.ts';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import type { SharedAssetRecord } from '../contracts/shared-assets.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { ModelImportService } from '../model/model-import-service.ts';
import { ModelResourceService } from '../model/model-resource-service.ts';
import { parseMaterialSource } from '../model/material-source.ts';
import { materialTextureIds } from '../model/material-textures.ts';
import { inspectModelImage } from '../model/model-image-inspection.ts';
import { captureSharedAsset } from './capture.ts';
import { fail, hash, json, LIBRARY_LIMITS, safeRead } from './files.ts';
import { SharedAssetStore } from './store.ts';
import { SHARED_AUDIO_FILE_LIMIT } from './audio.ts';
import { CONTENT_IMPORT_LIMITS } from '../contracts/content-extension.ts';
import { importBuiltinQoi } from '../compiler/builtin-content-extensions.ts';

/** Asset workspace only: no project manifest, Game IR, SDK, runtime or project transaction. */
export function draftLibrarySource(
  store: SharedAssetStore,
  cacheRoot: string,
  input: LibrarySourceInput,
  inspector: string,
) {
  if (
    typeof input.license !== 'string' ||
    !input.license.trim() ||
    input.license.length > 2048 ||
    !Array.isArray(input.dependencies) ||
    input.dependencies.length > 16
  )
    fail('需要来源/许可说明，依赖不能超过 16 项。');
  mkdirSync(cacheRoot, { recursive: true });
  const scratch = mkdtempSync(join(cacheRoot, 'asset-source-'));
  const resourceId = 'library-source:' + randomUUID();
  const records: SharedAssetRecord[] = [];
  let extensionReceipt: Record<string, unknown> | undefined;
  const put = (path: string, bytes: Buffer) => {
    assertModelTransactionPaths(scratch, [path]);
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), bytes);
  };
  const apply = (
    states: Array<{ path: string; content: string | null; encoding?: string }>,
  ) => {
    for (const state of states)
      if (state.content !== null)
        put(
          state.path,
          Buffer.from(
            state.content,
            state.encoding === 'base64' ? 'base64' : 'utf8',
          ),
        );
  };
  try {
    let material: MaterialSource | null =
      'material' in input.source
        ? parseMaterialSource(JSON.stringify(input.source.material))
        : null;
    let source: { path: string; bytes: Buffer; mime: string } | null = null;
    if ('files' in input.source) {
      const paths = input.source.files;
      if (
        !Array.isArray(paths) ||
        !paths.length ||
        paths.length > LIBRARY_LIMITS.files ||
        paths.some((p) => typeof p !== 'string' || !p)
      )
        fail('未选择有效的素材文件。');
      if (
        new Set(paths.map((p) => resolve(p).toLowerCase())).size !==
        paths.length
      )
        fail('重复的源文件路径。');
      if (!/\.(glb|gltf|obj)$/i.test(paths[0]) && paths.length !== 1)
        fail('音频、贴图或材质源每次只能选择一个；材质依赖请从库中明确选择。');
      if (
        !/\.(glb|gltf|obj|png|jpe?g|qoi|wav)$/i.test(paths[0]) &&
        !paths[0].toLowerCase().endsWith('.material.json')
      )
        fail(
          '支持静态 GLB/glTF/OBJ、PNG/JPEG、sRGB QOI、.material.json 和 PCM RIFF/WAVE；不支持 MP3/OGG。',
        );
      const root = dirname(resolve(paths[0]));
      let total = 0;
      for (const path of paths) {
        const local = relative(root, resolve(path)).replaceAll('\\', '/');
        if (!local || local.startsWith('../') || local.includes(':'))
          fail('依赖文件必须位于主文件目录内。');
        const bytes = safeRead(
          root,
          local,
          Math.min(
            /\.wav$/i.test(paths[0])
              ? SHARED_AUDIO_FILE_LIMIT
              : /\.qoi$/i.test(paths[0]) ? CONTENT_IMPORT_LIMITS.inputBytes : 128 * 1024 * 1024,
            LIBRARY_LIMITS.bytes - total,
          ),
        );
        total += bytes.length;
        put('assets/source/' + local, bytes);
        if (!source)
          source = {
            path: 'assets/source/' + local,
            bytes,
            mime:
              extname(local).toLowerCase() === '.wav'
                ? 'audio/wav'
                : extname(local).toLowerCase() === '.png'
                  ? 'image/png'
                  : 'image/jpeg',
          };
      }
      if (paths[0].toLowerCase().endsWith('.material.json'))
        material = parseMaterialSource(source!.bytes.toString('utf8'));
    }
    if (source && /\.qoi$/i.test(source.path)) {
      if (input.dependencies.length) fail('QOI导入不接受额外依赖。');
      const imported = importBuiltinQoi(source.bytes, input.extension);
      const path = 'assets/derived/' + imported.receipt.outputSha256 + '.png';
      put(path, imported.bytes);
      extensionReceipt = { type: 'content-extension', ...imported.receipt };
      source = { path, bytes: imported.bytes, mime: 'image/png' };
    } else if (input.extension !== undefined) {
      fail('此源格式不消费内容扩展选择。', 'CONTENT_EXTENSION_FORMAT');
    }
    const writeManifest = () =>
      put(
        'assets/asset-manifest.json',
        json({ schemaVersion: '1.0.0', assets: records }),
      );
    if (material) {
      const needed = new Set(materialTextureIds(material));
      for (const dependency of input.dependencies) {
        const payload = new SharedAssetStore(dependency.root).payload(
          dependency.assetId,
          dependency.revision,
          dependency.releaseHash,
        );
        if (
          payload.release.content.kind !== 'texture' ||
          !needed.has(payload.release.content.resourceId)
        )
          fail('所选依赖不是材质声明的贴图。');
        const record = payload.release.content.assets.find(
          (a) => a.id === payload.release.content.resourceId,
        )!;
        if (records.some((a) => a.id === record.id))
          fail('贴图语义身份重复，无法确定依赖。');
        const bytes = payload.files.get(record.path)!;
        inspectModelImage(bytes, record.mime, inspector);
        const path =
          'assets/textures/' +
          record.sha256 +
          (record.mime === 'image/png' ? '.png' : '.jpg');
        put(path, bytes);
        records.push({
          id: record.id,
          path,
          kind: 'image',
          mime: record.mime,
          sha256: hash(bytes),
          bytes: bytes.length,
          status: 'ready',
        });
      }
      if ([...needed].some((id) => !records.some((a) => a.id === id)))
        fail('材质缺少明确选择的贴图依赖。');
      material.materialId = resourceId;
      const bytes = json(material),
        path = 'assets/materials/' + hash(resourceId) + '.material.json';
      put(path, bytes);
      records.push({
        id: resourceId,
        path,
        kind: 'material',
        mime: 'application/json',
        sha256: hash(bytes),
        bytes: bytes.length,
        status: 'ready',
      });
      writeManifest();
    } else if (source && /\.wav$/i.test(source.path)) {
      if (input.dependencies.length) fail('单个音频不接受额外依赖。');
      records.push({
        id: resourceId,
        path: source.path,
        kind: 'audio',
        mime: 'audio/wav',
        bytes: source.bytes.length,
        sha256: hash(source.bytes),
        status: 'ready',
      });
      writeManifest();
    } else if (source && /\.(png|jpe?g)$/i.test(source.path)) {
      if (input.dependencies.length) fail('贴图不接受额外依赖。');
      inspectModelImage(source.bytes, source.mime, inspector);
      records.push({
        id: resourceId,
        path: source.path,
        kind: 'image',
        mime: source.mime,
        bytes: source.bytes.length,
        sha256: hash(source.bytes),
        status: 'ready',
      });
      writeManifest();
    } else if (
      source &&
      /\.(glb|gltf|obj)$/i.test(source.path) &&
      'files' in input.source
    ) {
      if (input.dependencies.length) fail('模型依赖应随源文件明确选择。');
      writeManifest();
      const service = new ModelImportService(scratch, inspector);
      const root = dirname(resolve(input.source.files[0]));
      const args = {
        importId: resourceId + '/import',
        modelId: resourceId + '/model',
        resourceId,
        sourcePath: source.path,
        files: input.source.files.map(
          (path) =>
            'assets/source/' +
            relative(root, resolve(path)).replaceAll('\\', '/'),
        ),
        license: input.license,
        normalMaps: true,
      };
      const inspection = service.inspect(args);
      const created = service.create({
        ...args,
        expectedSnapshotHash: inspection.report.snapshotHash,
        expectedSettingsHash: inspection.report.settingsHash,
      });
      apply(created.after);
      const publisher = new ModelResourceService(scratch, inspector);
      const query = publisher.query({
        resourceId,
        path: created.data.descriptorPath,
      });
      const published = publisher.publish({
        resourceId,
        path: created.data.descriptorPath,
        expectedSourceHash: query.sourceHash,
        expectedManifestHash: query.manifestHash,
        expectedArtifactHash: query.artifactHash,
      });
      apply(published.after);
    } else
      fail(
        '支持静态 GLB/glTF/OBJ、PNG/JPEG、.material.json 和 PCM RIFF/WAVE。',
      );
    const captured = captureSharedAsset(scratch, resourceId, inspector, null);
    if (extensionReceipt) captured.content.provenance.push(extensionReceipt);
    captured.content.provenance.push({
      type: 'local-library-source',
      license: input.license,
      filenames:
        'files' in input.source
          ? input.source.files.map((p) => basename(p))
          : [],
      capturedAt: new Date().toISOString(),
    });
    // The captured immutable bytes, not a temporary workspace or mutable source file, are approved.
    captured.content.sourceGuards = [];
    return store.draft(captured, input.metadata);
  } finally {
    const within = relative(resolve(cacheRoot), resolve(scratch));
    if (
      !within ||
      within.startsWith('..') ||
      within.includes(':') ||
      !basename(scratch).startsWith('asset-source-')
    )
      fail('素材准备目录回收路径无效。');
    assertModelTransactionPaths(cacheRoot, [within]);
    rmSync(scratch, { recursive: true, force: true });
  }
}
