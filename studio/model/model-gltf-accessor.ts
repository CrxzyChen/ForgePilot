import { ModelDocumentError } from '../contracts/model-error.ts';

export type StaticAccessorUsage =
  | 'position'
  | 'normal'
  | 'uv0'
  | 'indices'
  | 'tangent';

/** Internal static glTF adapter. Array indices never become authoring identities. */
export function readStaticGltfAccessor(
  document: Record<string, unknown>,
  buffers: readonly Uint8Array[],
  index: unknown,
  usage: StaticAccessorUsage,
): { values: number[]; count: number; width: number } {
  const path = typeof index === 'number' ? `/accessors/${index}` : '/accessors';
  const fail = (message: string, unsupported = false): never => {
    throw new ModelDocumentError(
      unsupported
        ? 'MODEL_GLTF_ACCESSOR_UNSUPPORTED'
        : 'MODEL_GLTF_ACCESSOR_INVALID',
      path,
      message,
    );
  };
  const integer = (value: unknown, maximum = 128 * 1024 * 1024): number => {
    if (
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > maximum
    )
      fail('Expected a bounded non-negative integer.');
    return value as number;
  };
  const entry = (table: unknown, at: unknown): Record<string, unknown> => {
    if (!Array.isArray(table) || table.length > 4096)
      return fail('Missing or oversized glTF table.');
    const value = table[integer(at, table.length - 1)];
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return fail('Expected a glTF object.');
    return value;
  };
  const accessor = entry(document.accessors, index);
  if (accessor.sparse !== undefined || accessor.extensions !== undefined)
    fail(
      'Sparse/extended accessors are not supported by this static adapter.',
      true,
    );
  const width =
    usage === 'indices' ? 1 : usage === 'uv0' ? 2 : usage === 'tangent' ? 4 : 3;
  if (accessor.type !== (width === 1 ? 'SCALAR' : `VEC${width}`))
    fail('Accessor type does not match attribute usage.');
  const component = accessor.componentType;
  const normalized =
    accessor.normalized === undefined ? false : accessor.normalized;
  if (typeof normalized !== 'boolean') fail('normalized must be boolean.');
  const valid =
    usage === 'indices'
      ? [5121, 5123, 5125].includes(component as number) && !normalized
      : (component === 5126 && !normalized) ||
        (usage === 'uv0' &&
          [5121, 5123].includes(component as number) &&
          normalized);
  if (!valid)
    fail('Unsupported component/normalization for static attribute.', true);
  const size = component === 5121 ? 1 : component === 5123 ? 2 : 4;
  const count = integer(accessor.count, 300000);
  if (!count) fail('Accessor count must be positive.');
  let view: DataView | null = null,
    start = 0,
    stride = size * width;
  if (accessor.bufferView === undefined) {
    if (accessor.byteOffset !== undefined)
      fail('byteOffset requires a bufferView.');
  } else {
    const descriptor = entry(document.bufferViews, accessor.bufferView);
    const bufferIndex = integer(descriptor.buffer, 255);
    const bufferDescriptor = entry(document.buffers, bufferIndex);
    const bytes = buffers[bufferIndex];
    const declared = integer(bufferDescriptor.byteLength);
    if (
      !bytes ||
      bytes.byteLength < declared ||
      bytes.byteLength > 128 * 1024 * 1024
    )
      fail('Buffer bytes missing or out of budget.');
    const offset = integer(
        descriptor.byteOffset === undefined ? 0 : descriptor.byteOffset,
      ),
      length = integer(descriptor.byteLength);
    const local = integer(
      accessor.byteOffset === undefined ? 0 : accessor.byteOffset,
    );
    if (!length || offset + length > declared)
      fail('Buffer view exceeds declared buffer.');
    if (descriptor.byteStride !== undefined) {
      stride = integer(descriptor.byteStride, 252);
      if (usage === 'indices' || stride < 4 || stride % 4)
        fail('Invalid byteStride.');
    }
    if (
      stride < size * width ||
      local % size ||
      (offset + local) % size ||
      (usage !== 'indices' && (local % 4 || (count > 1 && stride % 4)))
    )
      fail('Misaligned or undersized accessor stride.');
    if (local + stride * (count - 1) + size * width > length)
      fail('Accessor exceeds buffer view.');
    if (
      descriptor.target !== undefined &&
      descriptor.target !== (usage === 'indices' ? 34963 : 34962)
    )
      fail('Buffer target conflicts with usage.');
    view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    start = offset + local;
  }
  const values = Array.from({ length: count * width }, () => 0);
  const minimum = Array(width).fill(Infinity) as number[],
    maximum = Array(width).fill(-Infinity) as number[];
  for (let row = 0; row < count; row++)
    for (let column = 0; column < width; column++) {
      const offset = start + row * stride + column * size;
      const raw = !view
        ? 0
        : component === 5126
          ? view.getFloat32(offset, true)
          : size === 1
            ? view.getUint8(offset)
            : size === 2
              ? view.getUint16(offset, true)
              : view.getUint32(offset, true);
      if (!Number.isFinite(raw)) fail('Non-finite attribute value.');
      if (
        usage === 'indices' &&
        raw === (size === 1 ? 255 : size === 2 ? 65535 : 4294967295)
      )
        fail('Primitive restart indices are forbidden by glTF.');
      minimum[column] = Math.min(minimum[column], raw);
      maximum[column] = Math.max(maximum[column], raw);
      values[row * width + column] = normalized
        ? raw / (size === 1 ? 255 : 65535)
        : raw;
    }
  for (const [field, actual] of [
    ['min', minimum],
    ['max', maximum],
  ] as const) {
    const declared = accessor[field];
    if (declared === undefined && usage !== 'position') continue;
    if (
      !Array.isArray(declared) ||
      declared.length !== width ||
      declared.some((n) => typeof n !== 'number' || !Number.isFinite(n))
    )
      fail(`Invalid ${field} bounds.`);
    if (
      view &&
      (declared as number[]).some(
        (n, i) => (component === 5126 ? Math.fround(n) : n) !== actual[i],
      )
    )
      fail(`${field} does not match decoded bytes.`);
  }
  return { values, count, width };
}
