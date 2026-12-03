import {hasAsciiControl} from '../contracts/ascii-control.ts';
import { ProjectError } from '../contracts/project.ts';
import type { SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import type { NativeMaterialBinding } from '../contracts/native-material-binding.ts';
import { NATIVE_MATERIAL_DESCRIPTOR } from '../contracts/native-material-descriptor.ts';
import { parseNativeMaterialPolicy } from './native-render-policy.ts';
export function nativeMaterialDescriptor(
  resources: readonly RuntimeAssetReference[],
) {
  const images = resources
    .filter((r) => r.kind === 'image')
    .map((r) => r.id)
    .sort();
  if (images.length > 64 || new Set(images).size !== images.length)
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_INVALID',
      'Image catalog exceeds64 or has duplicate IDs.',
    );
  const descriptor = structuredClone(NATIVE_MATERIAL_DESCRIPTOR);
  return {
    ...descriptor,
    fields: descriptor.fields.map((field) =>
      ['texture', 'normalTexture', 'metallicRoughnessTexture'].includes(
        field.name,
      )
        ? { ...field, constraints: { resourceCatalog: images } }
        : field,
    ),
  };
}
/** Strict installed source contract; partial delivery never silently ignores a slot. */
export function selectedNativeMaterial(
  component: SceneObjectDocument['components'][number],
  resources: ReadonlyMap<string, RuntimeAssetReference>,
) {
  const names = NATIVE_MATERIAL_DESCRIPTOR.fields.map((f) => f.name),
    data = component.data;
  if (
    component.type !== NATIVE_MATERIAL_DESCRIPTOR.type ||
    Object.keys(data).length !== names.length ||
    names.some((name) => !Object.hasOwn(data, name)) ||
    Object.keys(data).some((name) => !names.includes(name))
  )
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_INVALID',
      'Expected exactly ten selected material fields.',
    );
  const textures: Record<string, string> = {};
  for (const [field, slot] of [
    ['texture', 'baseColor'],
    ['normalTexture', 'normal'],
    ['metallicRoughnessTexture', 'metallicRoughness'],
  ] as const) {
    const value = data[field];
    if (typeof value !== 'string')
      throw new ProjectError(
        'NATIVE_RENDER_MATERIAL_INVALID',
        'Material image slot must be empty or a semantic image ID.',
      );
    if (value !== '') textures[slot] = value;
  }
  const policy = parseNativeMaterialPolicy(
    {
      mode: data.mode,
      alpha: data.alpha,
      cutoff: data.cutoff,
      metallic: data.metallic,
      roughness: data.roughness,
      color: data.color,
      doubleSided: data.doubleSided,
      textures,
    },
    resources,
  );
  const binding: NativeMaterialBinding = {
    mode: policy.mode,
    alpha: policy.alpha,
    cutoff: policy.cutoff,
    metallic: policy.metallic,
    roughness: policy.roughness,
    doubleSided: policy.doubleSided,
    ...(policy.textures.normal
      ? { normalTexture: policy.textures.normal }
      : {}),
    ...(policy.textures.metallicRoughness
      ? { metallicRoughnessTexture: policy.textures.metallicRoughness }
      : {}),
  };
  return { binding, color: policy.color, texture: policy.textures.baseColor };
}

export function validateNativeMaterialBinding(
  value: unknown,
): asserts value is NativeMaterialBinding {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_INVALID',
      'Expected detached material parameters.',
    );
  const row = value as Record<string, unknown>,
    names = ['mode', 'alpha', 'cutoff', 'metallic', 'roughness', 'doubleSided'];
  const optional = ['normalTexture', 'metallicRoughnessTexture'];
  for (const field of optional)
    if (Object.hasOwn(row, field)) validateNativeMaterialImage(row[field]);
  if (
    names.some((key) => !Object.hasOwn(row, key)) ||
    Object.keys(row).some(
      (key) => !names.includes(key) && !optional.includes(key),
    ) ||
    !['pbr', 'toon'].includes(String(row.mode)) ||
    !['opaque', 'mask'].includes(String(row.alpha)) ||
    typeof row.doubleSided !== 'boolean' ||
    ['cutoff', 'metallic', 'roughness'].some(
      (key) =>
        typeof row[key] !== 'number' ||
        !Number.isFinite(row[key]) ||
        !Number.isFinite(Math.fround(row[key])) ||
        row[key] < 0 ||
        row[key] > 1,
    )
  )
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_INVALID',
      'Invalid detached material parameter.',
    );
}

/** Pure detached reference validation; no filesystem or device access. */
export function validateNativeMaterialImage(
  value: unknown,
): asserts value is RuntimeAssetReference {
  const row = value as Record<string, unknown>;
  const required = ['id', 'kind', 'sourceHash', 'projectPath'],
    allowed = [...required, 'derivedHash', 'variant'];
  if (
    !row ||
    typeof row !== 'object' ||
    Array.isArray(row) ||
    required.some((key) => !Object.hasOwn(row, key)) ||
    Object.keys(row).some((key) => !allowed.includes(key)) ||
    row.kind !== 'image' ||
    typeof row.id !== 'string' ||
    row.id.length > 256 ||
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(row.id) ||
    typeof row.sourceHash !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(row.sourceHash) ||
    (Object.hasOwn(row, 'derivedHash') &&
      (typeof row.derivedHash !== 'string' ||
        !/^[0-9a-f]{64}$/u.test(row.derivedHash))) ||
    (Object.hasOwn(row, 'variant') &&
      (typeof row.variant !== 'string' || row.variant.length > 256)) ||
    typeof row.projectPath !== 'string' ||
    row.projectPath.length > 1024 ||
    (/[\\:]/u.test(row.projectPath) || hasAsciiControl(row.projectPath)) ||
    row.projectPath.startsWith('/') ||
    row.projectPath
      .split('/')
      .some((p) => p === '' || p === '.' || p === '..') ||
    !/\.(png|jpe?g)$/iu.test(row.projectPath)
  )
    throw new ProjectError(
      'NATIVE_RENDER_MATERIAL_INVALID',
      'Invalid detached hash image reference.',
    );
}
