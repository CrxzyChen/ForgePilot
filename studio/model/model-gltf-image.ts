import { ModelDocumentError } from '../contracts/model-error.ts';
import { inspectModelImage } from './model-image-inspection.ts';
import { normalizeEmbeddedPngAlignment } from './model-image-alignment.ts';

function fail(path: string, message: string): never {
  throw new ModelDocumentError('MODEL_GLTF_IMAGE_INVALID', path, message);
}

/** Resolves URI spelling only. Never performs filesystem or network access. */
export function modelDependencyPath(uri: unknown): string {
  if (typeof uri !== 'string' || !uri.length || uri.length > 4096)
    return fail('/dependencies', 'Expected a bounded relative dependency URI.');
  // Do not reinterpret an escaped separator, double encoding, scheme or fragment.
  if (
    /[\\:#?]/u.test(uri) ||
    /\p{Cc}/u.test(uri) ||
    /%(?:2f|5c|25)/iu.test(uri)
  )
    return fail('/dependencies', 'Unsafe dependency URI.');
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    return fail('/dependencies', 'Invalid dependency URI encoding.');
  }
  const segments = decoded.split('/');
  if (
    segments.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        /[\\:<>"|?#%*]/u.test(part) ||
        /\p{Cc}/u.test(part) ||
        /[. ]$/u.test(part) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part),
    )
  )
    return fail(
      '/dependencies',
      'Dependency must have portable relative path segments.',
    );
  return decoded;
}

/** Internal image adapter over an already authorized, staged byte snapshot. */
export function readStaticGltfImages(
  document: Record<string, unknown>,
  buffers: readonly Uint8Array[],
  dependencies: ReadonlyMap<string, Uint8Array>,
  executable: string,
  inspect: typeof inspectModelImage = inspectModelImage,
) {
  let decodedBytes = 0;
  return readStaticGltfImageSources(document, buffers, dependencies).map(source => {
    const media = inspect(Buffer.from(source.bytes.buffer, source.bytes.byteOffset, source.bytes.byteLength), source.mimeType, executable);
    // Count logical images, including aliases, before renderer deduplication.
    decodedBytes += media.decodedBytes;
    if (decodedBytes > 256 * 1024 * 1024)
      return fail('/images', 'Decoded texture budget exceeded.');
    return { ...source, ...media };
  });
}

/** Pure extraction only. These bytes are not validated decoded images. */
export function readStaticGltfImageSources(
  document: Record<string, unknown>,
  buffers: readonly Uint8Array[],
  dependencies: ReadonlyMap<string, Uint8Array>,
) {
  const images = document.images === undefined ? [] : document.images;
  if (!Array.isArray(images) || images.length > 256 || dependencies.size > 256)
    return fail('/images', 'Image/dependency count exceeds budget.');
  const names = new Set<string>();
  let dependencyBytes = 0;
  for (const [name, bytes] of dependencies) {
    // Map keys are decoded relative paths; URI-encode each segment for validation.
    if (!name.isWellFormed())
      fail('/dependencies', 'Invalid Unicode in dependency path.');
    if (
      modelDependencyPath(name.split('/').map(encodeURIComponent).join('/')) !==
      name
    )
      fail('/dependencies', 'Noncanonical staged dependency path.');
    const folded = name.normalize('NFC').toLowerCase();
    if (names.has(folded))
      fail('/dependencies', 'Case/Unicode-colliding dependencies.');
    names.add(folded);
    dependencyBytes += bytes.byteLength;
    if (dependencyBytes > 128 * 1024 * 1024)
      fail('/dependencies', 'Staged dependency bytes exceed budget.');
  }
  const object = (value: unknown, path: string): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail(path, 'Expected an object.');
    return value as Record<string, unknown>;
  };
  const integer = (value: unknown, maximum: number, path: string): number => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > maximum
    )
      return fail(path, 'Invalid bounded integer.');
    return value;
  };
  return images.map((value, adapterImageIndex) => {
    const path = `/images/${adapterImageIndex}`;
    const image = object(value, path);
    if (image.extensions !== undefined)
      return fail(path, 'Extended images require an explicit adapter.');
    if ((image.uri === undefined) === (image.bufferView === undefined))
      return fail(path, 'Image requires exactly one URI or bufferView.');
    let bytes: Uint8Array;
    let dependencyPath: string | null = null;
    if (image.uri !== undefined) {
      dependencyPath = modelDependencyPath(image.uri);
      const found = dependencies.get(dependencyPath);
      if (!found)
        return fail(
          path,
          'Image dependency is missing from the authorized snapshot.',
        );
      bytes = found;
    } else {
      if (
        !Array.isArray(document.bufferViews) ||
        document.bufferViews.length > 4096 ||
        !Array.isArray(document.buffers) ||
        document.buffers.length > 256
      )
        return fail(path, 'Missing or oversized buffer table.');
      const view = object(
        document.bufferViews[
          integer(image.bufferView, document.bufferViews.length - 1, path)
        ],
        path,
      );
      if (
        view.byteStride !== undefined ||
        view.target !== undefined ||
        view.extensions !== undefined
      )
        return fail(
          path,
          'Image bufferView cannot use vertex layout or extensions.',
        );
      const at = integer(view.buffer, document.buffers.length - 1, path);
      const descriptor = object(document.buffers[at], path);
      const declared = integer(descriptor.byteLength, 128 * 1024 * 1024, path);
      const source = buffers[at];
      const offset = integer(
        view.byteOffset === undefined ? 0 : view.byteOffset,
        declared,
        path,
      );
      const length = integer(view.byteLength, declared, path);
      if (
        !source ||
        source.byteLength < declared ||
        source.byteLength > 128 * 1024 * 1024 ||
        !length ||
        offset + length > declared
      )
        return fail(path, 'Image bufferView exceeds available buffer bytes.');
      if (image.mimeType === undefined)
        return fail(path, 'Embedded image requires MIME type.');
      bytes = source.subarray(offset, offset + length);
    }
    // Signature only selects the decoder; success still requires complete decoding.
    const mime =
      image.mimeType === undefined
        ? bytes[0] === 137 && bytes[1] === 80
          ? 'image/png'
          : bytes[0] === 255 && bytes[1] === 216
            ? 'image/jpeg'
            : ''
        : image.mimeType;
    if (mime !== 'image/png' && mime !== 'image/jpeg')
      return fail(path, 'Only PNG/JPEG image contents are supported.');
    const normalized =
      image.bufferView !== undefined && mime === 'image/png'
        ? normalizeEmbeddedPngAlignment(bytes)
        : { bytes, paddingBytes: 0 };
    bytes = normalized.bytes;
    return {
      adapterImageIndex,
      dependencyPath,
      bytes,
      mimeType: mime,
      ...(normalized.paddingBytes
        ? { alignmentPaddingBytes: normalized.paddingBytes }
        : {}),
    };
  });
}
