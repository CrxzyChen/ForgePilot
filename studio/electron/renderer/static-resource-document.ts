import type {AnimationResourceDocument} from './animation-resource-document.ts';
import type {FrameImageResourceDocument} from './frame-image-resource-document.ts';
import type { ControllerResourceDocument } from './controller-resource-document.ts';
import type { MeshUploadResourceTarget } from '../../contracts/native-player-mesh-upload-source.ts';
import type { MeshUploadResource } from '../static-upload-resource.ts';
import type { StaticUploadSourceTarget } from '../../contracts/native-player-static-upload-source.ts';
import type { StaticUploadResource } from '../static-upload-resource.ts';

type ResourceTarget = StaticUploadSourceTarget | MeshUploadResourceTarget;
export type ResourceDocument<T extends ResourceTarget = StaticUploadSourceTarget> = {
  target: T; contentSha256: string; bytes: number;
  display: 'image' | 'text' | 'hex'; preview: string; truncated: boolean;
  width?: number; height?: number;
};
export type StaticResourceDocument = ResourceDocument;
export type UploadResourceDocument = ResourceDocument<ResourceTarget> | ControllerResourceDocument | FrameImageResourceDocument | AnimationResourceDocument;
const invalid = () => Error('STATIC_UPLOAD_RESOURCE_PROTOCOL: 资源读取结果无效。');
export function disposeStaticResourceDocument(value: UploadResourceDocument | null): void {
  if (value?.display === 'image') URL.revokeObjectURL(value.preview);
}
/** Hash the exact detached bytes that will be shown, not merely their receipt. */
async function prepareResourceDocument<T extends ResourceTarget>(value: StaticUploadResource | MeshUploadResource, target: T, current: () => boolean, format: string, assetKind: 'image' | 'mesh'): Promise<ResourceDocument<T> | null> {
  if (!current()) return null;
  target=structuredClone(target);
  if (!value || value.format !== format || JSON.stringify(value.target) !== JSON.stringify(target) || value.contentSha256 !== target.resource.contentSha256 ||
      !Number.isSafeInteger(value.bytes) || value.bytes < 0 || value.bytes > 67108864 || !(value.data instanceof Uint8Array) || value.data.byteLength !== value.bytes ||
      value.assetKind !== assetKind) throw invalid();
  const imageMetadata=value.image?{...value.image}:null, family=value.assetKind;
  const bytes = Uint8Array.from(value.data);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  if (!current()) return null;
  if (digest !== target.resource.contentSha256) throw Error('STATIC_UPLOAD_RESOURCE_HASH: 实际读取的资源字节已改变。');
  const common = { target: structuredClone(target), contentSha256: digest, bytes: bytes.length };
  if (family === 'image') {
    const image = imageMetadata, mime = /\.png$/iu.test(target.resource.path) ? 'image/png' : 'image/jpeg';
    if (!image || image.mime !== mime || !Number.isSafeInteger(image.width) || image.width < 1 || !Number.isSafeInteger(image.height) || image.height < 1) throw invalid();
    return { ...common, display: 'image', preview: URL.createObjectURL(new Blob([bytes], { type: mime })), truncated: false, width: image.width, height: image.height };
  }
  if (imageMetadata !== null) throw invalid();
  if (/\.obj$/iu.test(target.resource.path)) {
    try {
      const truncated = bytes.length > 65536;
      const preview = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, 65536), { stream: truncated });
      return { ...common, display: 'text', preview, truncated };
    } catch { /* Non-UTF8 OBJ stays inspectable as explicitly bounded raw bytes. */ }
  }
  const lines = [];
  for (let offset = 0; offset < Math.min(bytes.length, 256); offset += 16) {
    lines.push(offset.toString(16).padStart(8, '0') + '  ' + Array.from(bytes.subarray(offset, Math.min(offset + 16, 256)), byte => byte.toString(16).padStart(2, '0')).join(' '));
  }
  return { ...common, display: 'hex', preview: lines.join('\n'), truncated: bytes.length > 256 };
}

export function prepareStaticResourceDocument(value: StaticUploadResource, target: StaticUploadSourceTarget, current: () => boolean) {
  return prepareResourceDocument(value, target, current, 'static-upload-resource/1', target.category === 'static-texture' ? 'image' : 'mesh');
}
export function prepareMeshResourceDocument(value: MeshUploadResource, target: MeshUploadResourceTarget, current: () => boolean) {
  return prepareResourceDocument(value, target, current, 'mesh-upload-resource/1', target.role === 'mesh' ? 'mesh' : 'image');
}
