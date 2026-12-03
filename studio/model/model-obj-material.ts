import { ModelDocumentError } from '../contracts/model-error.ts';
import { modelDependencyPath } from './model-gltf-image.ts';

export type ObjMaterial = {
  name: string;
  baseColor: [number, number, number] | null;
  baseColorTexture: string | null;
};

/** Parses an authorized byte snapshot only. Unsupported appearance is reported, never discarded silently. */
export function readObjMaterials(source: Uint8Array) {
  const fail = (line: number, message: string): never => {
    throw new ModelDocumentError(
      'MODEL_OBJ_MATERIAL_INVALID',
      `/lines/${line}`,
      message,
    );
  };
  if (source.byteLength > 128 * 1024 * 1024)
    fail(0, 'MTL exceeds source budget.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(source);
  } catch {
    return fail(0, 'MTL must be valid UTF-8.');
  }
  const materials: ObjMaterial[] = [];
  const limitations: {
    material: string;
    field: string;
    path: string;
    message: string;
  }[] = [];
  const names = new Set<string>();
  let current: ObjMaterial | undefined;
  let fields = new Set<string>();
  const report = (line: number, field: string, message: string) => {
    if (limitations.length >= 4096)
      fail(line, 'Material report exceeds budget.');
    limitations.push({
      material: current!.name,
      field,
      path: `/lines/${line}`,
      message,
    });
  };
  for (const [offset, raw] of text.split(/\r?\n/u).entries()) {
    const line = offset + 1;
    if (raw.length > 65536) fail(line, 'MTL line exceeds budget.');
    const content = raw.split('#', 1)[0].trim();
    if (!content) continue;
    const match = /^(\S+)(?:\s+(.*))?$/u.exec(content)!;
    const field = match[1],
      value = match[2] ?? '';
    if (field === 'newmtl') {
      if (!value || value.length > 256 || /\p{Cc}/u.test(value))
        fail(line, 'Invalid material name.');
      if (names.has(value.normalize('NFC')))
        fail(line, 'Duplicate material name.');
      if (materials.length >= 16) fail(line, 'Material count exceeds budget.');
      names.add(value.normalize('NFC'));
      current = { name: value, baseColor: null, baseColorTexture: null };
      materials.push(current);
      fields = new Set();
      continue;
    }
    if (!current) fail(line, 'Material field precedes newmtl.');
    if (fields.has(field)) fail(line, 'Duplicate material field is ambiguous.');
    fields.add(field);
    if (field === 'Kd') {
      const parts = value.split(/\s+/u);
      if (parts[0] === 'spectral' || parts[0] === 'xyz') {
        report(
          line,
          field,
          'Only RGB Kd is supported; explicit conversion required.',
        );
        continue;
      }
      if (
        parts.length !== 3 ||
        parts.some(
          (part) =>
            !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(part) ||
            !Number.isFinite(Number(part)) ||
            Number(part) < 0 ||
            Number(part) > 1,
        )
      )
        fail(line, 'Kd requires three finite RGB values in [0,1].');
      current!.baseColor = parts.map(Number) as [number, number, number];
    } else if (field === 'map_Kd') {
      if (!value) fail(line, 'Missing map_Kd path.');
      if (value.startsWith('-')) {
        report(line, field, 'Texture options require explicit conversion.');
        continue;
      }
      // MTL paths are literal, not URI-encoded. Preserve spaces, reject traversal and schemes.
      current!.baseColorTexture = modelDependencyPath(
        value.split('/').map(encodeURIComponent).join('/'),
      );
    } else {
      report(
        line,
        field,
        'Unsupported material field requires explicit conversion.',
      );
    }
  }
  for (const material of materials) {
    if (material.baseColor === null) {
      if (limitations.length >= 4096)
        fail(0, 'Material report exceeds budget.');
      limitations.push({
        material: material.name,
        field: 'Kd',
        path: '/materials',
        message: 'No supported RGB Kd; choose an explicit base color.',
      });
    }
  }
  return { materials, limitations, requiresConversion: limitations.length > 0 };
}
