import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { ContentExtensionManifest, ImportedImage } from '../contracts/content-extension.ts';
import { decodeQoi } from '../resource-validation/qoi.ts';
import { ContentExtensionRegistry } from './content-extensions.ts';

export const QOI_EXTENSION: ContentExtensionManifest = Object.freeze({
  version: 'content-extension/1', id: 'engine:qoi', revision: 1,
  abi: 'content-image-import/1', symbol: 'decode_rgba8', license: 'Apache-2.0',
  mime: 'image/qoi', permissions: Object.freeze(['selected-bytes', 'image-output'] as const),
});
export const QOI_SELECTION = Object.freeze({ id: QOI_EXTENSION.id, revision: QOI_EXTENSION.revision, abi: QOI_EXTENSION.abi });
const sha = (v: Uint8Array) => createHash('sha256').update(v).digest('hex');
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let c = byte; for (let i = 0; i < 8; i++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(kind: string, data: Uint8Array): Buffer {
  const result = Buffer.alloc(data.length + 12); result.writeUInt32BE(data.length);
  result.write(kind, 4, 4, 'ascii'); result.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < result.length - 4; i++) crc = crcTable[(crc ^ result[i]!) & 255]! ^ (crc >>> 8);
  result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4); return result;
}
/** Called only with validated bounded registry output. PNG remains the runtime format. */
function png(image: ImportedImage): Buffer {
  const header = Buffer.alloc(13); header.writeUInt32BE(image.width); header.writeUInt32BE(image.height, 4);
  header[8] = 8; header[9] = 6;
  const stride = image.width * 4, rows = Buffer.alloc((stride + 1) * image.height);
  for (let y = 0; y < image.height; y++) rows.set(image.rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('sRGB', Buffer.from([0])), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Tool-owned install/use/retire. Input may pin an identity, never supply code. */
export function importBuiltinQoi(bytes: Uint8Array, selection: unknown = QOI_SELECTION) {
  const registry = new ContentExtensionRegistry();
  let result: { bytes: Buffer; receipt: ReturnType<ContentExtensionRegistry['invoke']>['receipt'] };
  try {
    registry.install(QOI_EXTENSION, { decode_rgba8: decodeQoi }, ['selected-bytes', 'image-output']);
    const token = registry.select(selection, 'image/qoi'), imported = registry.invoke(token, bytes);
    result = { bytes: png(imported.image), receipt: imported.receipt };
    registry.uninstall(token);
  } finally { registry.retire(); }
  return { bytes: result.bytes, receipt: { ...result.receipt,
    outputMime: 'image/png', outputSha256: sha(result.bytes), outputBytes: result.bytes.length,
    encoding: 'png-rgba8-zlib/1', retirement: registry.report() } };
}
