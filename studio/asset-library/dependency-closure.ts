import type { MaterialTextureSlots } from '../contracts/material-source.ts';
import { resolveSharedMetadata } from './metadata.ts';
import type {
  SharedAssetContent,
  SharedAssetRecord,
} from '../contracts/shared-assets.ts';
import { materialTextureIds } from '../model/material-textures.ts';
import { digest, fail, hash, LIBRARY_LIMITS } from './files.ts';

/** Common cold package closure. Roots provide their own typed semantic checks;
 * no asset, script or source path is followed merely because it is a string. */
export function sharedDependencyClosure(
  content: SharedAssetContent,
  files: ReadonlyMap<string, Buffer>,
  sourcePath: string,
) {
  const label = content.kind === 'animation' ? '动画' : '效果';
  if (
    content.files.length > LIBRARY_LIMITS.files ||
    files.size !== content.files.length ||
    new Set(content.files.map((file) => file.path.toLowerCase())).size !==
      content.files.length ||
    new Set(content.assets.map((asset) => asset.id)).size !==
      content.assets.length
  )
    fail(label + '包文件或资源身份重复、缺失或超过预算。');
  let total = 0;
  for (const file of content.files) {
    const bytes = files.get(file.path);
    digest(file.sha256);
    if (
      (!/^(assets|models)\//.test(file.path) && file.path !== sourcePath) ||
      /[\\:]/.test(file.path) ||
      Array.from(file.path).some((character) => character.charCodeAt(0) < 32) ||
      file.path
        .split('/')
        .some(
          (part) =>
            !part || part === '.' || part === '..' || /[. ]$/.test(part),
        )
    )
      fail(label + '包文件路径无效。');
    if (!bytes || bytes.length !== file.bytes || hash(bytes) !== file.sha256)
      fail(label + '包文件摘要或长度不符：' + file.path);
    total += bytes.length;
  }
  if (total !== content.payloadBytes || total > LIBRARY_LIMITS.bytes)
    fail(label + '包总字节预算或统计不符。');
  const usedFiles = new Set<string>(),
    usedAssets = new Set<string>();
  const read = (path: string, limit = LIBRARY_LIMITS.metadata) => {
    const bytes = files.get(path);
    if (!bytes || bytes.length > limit) fail(label + '依赖缺失或超过预算：' + path);
    usedFiles.add(path);
    return bytes;
  };
  const assets = new Map(content.assets.map((asset) => [asset.id, asset]));
  const metadata = (asset: SharedAssetRecord) => {
    resolveSharedMetadata(asset, read, content.kind === 'effect');
  };
  const registered = (id: string, kind: SharedAssetRecord['kind']) => {
    const asset = assets.get(id);
    if (
      !asset ||
      asset.kind !== kind ||
      asset.status !== 'ready' ||
      !asset.path.startsWith('assets/')
    )
      fail(label + '关联资源未就绪或类型不符：' + id);
    const record = content.files.find((file) => file.path === asset.path);
    if (
      !record ||
      record.sha256 !== asset.sha256 ||
      record.bytes !== asset.bytes
    )
      fail('资源记录与文件不符。');
    read(
      asset.path,
      kind === 'material'
        ? LIBRARY_LIMITS.metadata
        : kind === 'audio'
          ? 25 * 1024 * 1024
          : 128 * 1024 * 1024,
    );
    if (!usedAssets.has(id)) metadata(asset);
    usedAssets.add(id);
    return asset;
  };
  const textures = (material: MaterialTextureSlots) => {
    const ids = materialTextureIds(material);
    const graph = material.graph as
      | { nodes?: Array<{ resourceId?: string }> }
      | undefined;
    for (const node of graph?.nodes ?? [])
      if (typeof node.resourceId === 'string') ids.push(node.resourceId);
    for (const id of ids) {
      const image = registered(id, 'image');
      if (!['image/png', 'image/jpeg'].includes(image.mime))
        fail(label + ' PBR 贴图格式无效。');
    }
  };
  const finish = () => {
    if (
      usedFiles.size !== content.files.length ||
      usedAssets.size !== content.assets.length
    )
      fail(label + '包含有未声明依赖、额外资源或文件：' + JSON.stringify({
        files: content.files.filter(file => !usedFiles.has(file.path)).map(file => file.path).slice(0, 8),
        assets: content.assets.filter(asset => !usedAssets.has(asset.id)).map(asset => asset.id).slice(0, 8),
      }));
  };
  return { read, registered, textures, finish };
}
