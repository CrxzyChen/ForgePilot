import { existsSync, readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parseMaterialSource } from './material-source.ts';
import type { MaterialSource } from '../contracts/material-source.ts';
import { materialTextureIds } from './material-textures.ts';
import { modelSourceHash } from './model-build.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import type {
  AuthoringFileState,
  AuthoringMutation,
} from '../workspace/scene-authoring-service.ts';
const manifestPath = 'assets/asset-manifest.json';
type Asset = {
  id: string;
  path: string;
  kind: string;
  status: string;
  mime: string;
  bytes: number;
  sha256: string;
};
type Manifest = { schemaVersion: string; assets: Asset[] };
const fail = (message: string): never => {
  throw new ModelDocumentError('MATERIAL_AUTHORING_INVALID', '', message);
};
const isMaterialPath = (path: unknown): path is string =>
  typeof path === 'string' &&
  path.startsWith('assets/materials/') &&
  path.endsWith('.material.json');
function parseManifest(source: string): Manifest {
  let value;
  try {
    value = JSON.parse(source);
  } catch {
    return fail('Invalid asset manifest.');
  }
  if (
    value?.schemaVersion !== '1.0.0' ||
    !Array.isArray(value.assets) ||
    value.assets.some((a: unknown) => !a || typeof a !== 'object') ||
    new Set(value.assets.map((a: { id: string }) => a.id)).size !==
      value.assets.length
  )
    return fail('Invalid or duplicate manifest entries.');
  return value;
}
function registerSource(
  manifest: Manifest,
  path: string,
  source: string,
  material: MaterialSource,
) {
  const existing = manifest.assets.find(
    (asset) => asset.id === material.materialId,
  );
  if (
    (existing && (existing.path !== path || existing.kind !== 'material')) ||
    manifest.assets.some(
      (asset) => asset.path === path && asset.id !== material.materialId,
    )
  ) {
    return fail('Material identity or path already registered.');
  }
  for (const id of materialTextureIds(material)) {
    const image = manifest.assets.find((asset) => asset.id === id);
    if (
      !image ||
      image.kind !== 'image' ||
      image.status !== 'ready' ||
      !['image/png', 'image/jpeg'].includes(image.mime)
    ) {
      return fail('Material texture requires a ready PNG/JPEG image resource.');
    }
  }
  const sourceHash = modelSourceHash(source);
  manifest.assets = manifest.assets.filter(
    (asset) => asset.id !== material.materialId,
  );
  manifest.assets.push({
    ...existing,
    id: material.materialId,
    path,
    kind: 'material',
    status: 'ready',
    mime: 'application/json',
    bytes: Buffer.byteLength(source),
    sha256: sourceHash,
  });
  return sourceHash;
}
function assertRegistration(
  asset: Asset | undefined,
  path: string,
  source: string,
  sourceHash: string,
): void {
  if (
    !asset ||
    asset.path !== path ||
    asset.kind !== 'material' ||
    asset.status !== 'ready' ||
    asset.sha256 !== sourceHash ||
    asset.bytes !== Buffer.byteLength(source)
  ) {
    fail('Material registration does not match source.');
  }
}
/** Source and registration are one guarded journal transaction, never direct writes. */
export class MaterialAuthoringService {
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }
  private path(value: unknown) {
    if (
      typeof value !== 'string' ||
      value.length > 512 ||
      !isMaterialPath(value)
    )
      return fail('Expected assets/materials/*.material.json.');
    assertModelTransactionPaths(this.root, [value]);
    return value;
  }
  private read(path: string, limit: number) {
    assertModelTransactionPaths(this.root, [path]);
    const absolute = join(this.root, path);
    if (
      !existsSync(absolute) ||
      !lstatSync(absolute).isFile() ||
      lstatSync(absolute).size > limit
    )
      return fail('Missing or oversized source.');
    return readFileSync(absolute, 'utf8');
  }
  private manifest() {
    const source = this.read(manifestPath, 16_000_000);
    return { source, value: parseManifest(source) };
  }
  private validateManifestEdits(
    original: Manifest,
    candidate: Manifest,
    editedPaths: ReadonlySet<string>,
  ): void {
    const proposed = new Map(
      candidate.assets.map((asset) => [asset.id, asset]),
    );
    for (const prior of original.assets) {
      if (
        prior.kind !== 'material' ||
        !isMaterialPath(prior.path) ||
        editedPaths.has(prior.path)
      )
        continue;
      const next = proposed.get(prior.id);
      if (isDeepStrictEqual(prior, next)) continue;
      const source = this.read(prior.path, 1_000_000);
      assertRegistration(next, prior.path, source, modelSourceHash(source));
      if (
        next?.mime !== 'application/json' ||
        parseMaterialSource(source).materialId !== prior.id
      )
        return fail('Material registration does not match source.');
    }
  }
  /** An older reviewed proposal may contain only the material file. Validate its
   * exact approved bytes against the effective registration without extending the diff. */
  validateApprovedSource(
    path: string,
    source: string,
    candidates: ReadonlyMap<string, Buffer | null>,
  ): void {
    if (path === manifestPath && existsSync(join(this.root, manifestPath))) {
      this.validateManifestEdits(
        this.manifest().value,
        parseManifest(source),
        new Set(candidates.keys()),
      );
      return;
    }
    if (!isMaterialPath(path)) return;
    const onDisk = this.manifest();
    const replacement = candidates.get(manifestPath);
    const rows =
      replacement === undefined
        ? onDisk.value.assets
        : replacement === null
          ? []
          : parseManifest(replacement.toString('utf8')).assets;
    const registered = rows.find((asset) => asset.path === path);
    if (
      !registered &&
      !onDisk.value.assets.some((asset) => asset.path === path)
    )
      return;
    const material = parseMaterialSource(source);
    assertRegistration(registered, path, source, modelSourceHash(source));
    if (registered?.id !== material.materialId)
      fail('Material registration does not match source.');
  }
  /** Reconcile every material in a text edit against the same candidate manifest. */
  planTextEdits(
    before: AuthoringFileState[],
    after: AuthoringFileState[],
  ): void {
    const edits = after.filter((file) => isMaterialPath(file.path));
    const selected = after.find((file) => file.path === manifestPath);
    if (!edits.length && !selected) return;
    const previous = new Map(before.map((file) => [file.path, file.content]));
    const oldManifest = selected
      ? previous.get(manifestPath)
      : this.read(manifestPath, 16_000_000);
    if (!edits.length && !oldManifest) return;
    const manifest = parseManifest(selected?.content ?? oldManifest ?? '');
    const original =
      selected && oldManifest ? parseManifest(oldManifest) : manifest;
    if (selected && oldManifest)
      this.validateManifestEdits(
        original,
        manifest,
        new Set(edits.map((file) => file.path)),
      );
    if (!edits.length) return;
    for (const edit of edits) {
      const path = this.path(edit.path);
      if (edit.content === null || Buffer.byteLength(edit.content) > 1_000_000)
        return fail('Missing or oversized source.');
      const material = parseMaterialSource(edit.content);
      // Existing registrations also anchor repair of malformed legacy source.
      // Raw, unregistered files acquire their first stable ID on successful save.
      const prior = original.assets.find((asset) => asset.path === path);
      if (prior && prior.id !== material.materialId)
        return fail('Editing cannot change material identity.');
      registerSource(manifest, path, edit.content, material);
    }
    const content = JSON.stringify(manifest, null, 2) + '\n';
    if (Buffer.byteLength(content) > 16_000_000)
      return fail('Oversized asset manifest.');
    if (selected) {
      selected.content = content;
    } else {
      before.push({ path: manifestPath, content: oldManifest ?? null });
      after.push({ path: manifestPath, content });
    }
  }
  query(input: Record<string, unknown>) {
    if (Object.keys(input).length !== 1 || !Object.hasOwn(input, 'path'))
      return fail('Expected path.');
    const path = this.path(input.path),
      source = this.read(path, 1_000_000),
      material = parseMaterialSource(source),
      manifest = this.manifest(),
      sourceHash = modelSourceHash(source);
    const asset = manifest.value.assets.find(
      (a: { id: string }) => a.id === material.materialId,
    );
    assertRegistration(asset, path, source, sourceHash);
    return {
      path,
      source,
      sourceHash,
      manifestHash: modelSourceHash(manifest.source),
      material,
    };
  }
  mutate(command: string, input: Record<string, unknown>): AuthoringMutation {
    if (
      !['material.create', 'material.edit'].includes(command) ||
      Object.keys(input).length !== 4 ||
      !['path', 'material', 'expectedSourceHash', 'expectedManifestHash'].every(
        (k) => Object.hasOwn(input, k),
      )
    )
      return fail('Invalid material command fields.');
    const path = this.path(input.path),
      material = parseMaterialSource(JSON.stringify(input.material)),
      manifest = this.manifest();
    if (modelSourceHash(manifest.source) !== input.expectedManifestHash)
      return fail('Manifest changed; query again.');
    const before = existsSync(join(this.root, path))
      ? this.read(path, 1_000_000)
      : null;
    if (
      command === 'material.create'
        ? before !== null || input.expectedSourceHash !== null
        : before === null ||
          modelSourceHash(before) !== input.expectedSourceHash
    )
      return fail('Material source changed or create target exists.');
    const existing = manifest.value.assets.find(
      (a: { id: string }) => a.id === material.materialId,
    );
    if (command === 'material.create') {
      if (
        existing ||
        manifest.value.assets.some((a: { path: string }) => a.path === path)
      )
        return fail('Material identity or path already registered.');
    } else {
      const prior = this.query({ path });
      if (prior.material.materialId !== material.materialId)
        return fail('Editing cannot change material identity.');
    }
    const source = JSON.stringify(material, null, 2) + '\n',
      sourceHash = registerSource(manifest.value, path, source, material);
    return {
      label: command === 'material.create' ? '创建共享材质' : '编辑共享材质',
      message: `已更新材质 ${material.name}`,
      before: [
        { path, content: before },
        { path: manifestPath, content: manifest.source },
      ],
      after: [
        { path, content: source },
        {
          path: manifestPath,
          content: JSON.stringify(manifest.value, null, 2) + '\n',
        },
      ],
      data: { path, materialId: material.materialId, sourceHash },
    };
  }
}
