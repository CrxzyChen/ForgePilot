import type { SceneDocument, SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import type { NativeRenderSelection } from '../contracts/native-render-project.ts';
import { REFLECTION_PROBES_LIMITS as LIMITS, type NativeReflectionProbes, type NativeReflectionProbeResource } from '../contracts/native-reflection-probes.ts';
import { sameLightProbeResource } from './native-light-probes.ts';
import { ProjectError } from '../contracts/project.ts';

const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const semantic = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const path = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 1024 && !/[\\:\p{Cc}]/u.test(v) && v.split('/').every(p => p && p !== '.' && p !== '..');
const finite = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && Number.isFinite(Math.fround(v)) && v >= lo && v <= hi;
function fail(message: string): never { throw new ProjectError('NATIVE_REFLECTION_PROBES_INVALID', message); }
function record(v: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('Expected reflection record.');
  const r = v as Record<string, unknown>;
  if (required.some(k => !Object.hasOwn(r, k)) || Object.keys(r).some(k => !required.includes(k) && !optional.includes(k))) fail('Missing or unknown reflection field.');
  return r;
}
function tuple(v: unknown): number[] {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(n => finite(n, -100000, 100000))) fail('Expected finite bounded world tuple.');
  return v as number[];
}
function dependency(v: unknown): RuntimeAssetReference {
  const d = record(v, ['id', 'kind', 'sourceHash', 'projectPath'], ['derivedHash', 'variant']);
  if (!semantic(d.id) || !hash(d.sourceHash) || !path(d.projectPath) ||
      (Object.hasOwn(d, 'derivedHash') && !hash(d.derivedHash)) ||
      (Object.hasOwn(d, 'variant') && (typeof d.variant !== 'string' || new TextEncoder().encode(d.variant).byteLength > 256))) fail('Invalid reflection dependency identity.');
  const p = d.projectPath as string;
  if (!(d.kind === 'mesh' ? /\.(obj|glb)$/iu.test(p) : d.kind === 'image' ? /\.(png|jpe?g)$/iu.test(p) : d.kind === 'light-probes' && p.endsWith('.light-probes.json') && !Object.hasOwn(d, 'derivedHash') && !Object.hasOwn(d,'variant'))) fail('Unsupported reflection dependency.');
  return d as RuntimeAssetReference;
}
/** Header/content admission. The native owner verifies actual contributor and lighting signatures. */
export function parseNativeReflectionProbeResource(input: unknown, catalog?: ReadonlyMap<string, RuntimeAssetReference>): NativeReflectionProbeResource {
  const r = record(input, ['version', 'bakerVersion', 'source', 'resolution', 'mipCount', 'layout', 'probes']);
  if (r.version !== 'native-reflection-probes-resource/1' || r.bakerVersion !== 'reflection-capture-gpu/1' || r.resolution !== 64 || r.mipCount !== 7 || r.layout !== 'mip-face-row-rgba16') fail('Unsupported reflection resource/capture/layout version.');
  const source = record(r.source, ['contributors', 'lightingHash', 'dependencies']);
  if (!hash(source.lightingHash) || !Array.isArray(source.contributors) || source.contributors.length > LIMITS.contributors || !Array.isArray(source.dependencies) || source.dependencies.length > LIMITS.dependencies) fail('Invalid bounded reflection source.');
  const ids = new Set<string>();
  for (const value of source.contributors) {
    const c = record(value, ['id', 'signature']);
    if (!semantic(c.id) || !hash(c.signature) || ids.has(c.id)) fail('Invalid or duplicate static contributor.');
    ids.add(c.id);
  }
  ids.clear();
  for (const value of source.dependencies) {
    const d = dependency(value);
    if (ids.has(d.id)) fail('Duplicate reflection dependency.');
    ids.add(d.id);
    const current = catalog?.get(d.id);
    if (catalog && (!current || !sameLightProbeResource(d, current))) throw new ProjectError('NATIVE_REFLECTION_PROBES_DEPENDENCY_MISMATCH', `Reflection dependency differs: ${d.id}`);
  }
  if (!Array.isArray(r.probes) || r.probes.length < 1 || r.probes.length > LIMITS.probes) fail('Expected one to four reflection probes.');
  ids.clear();
  for (const value of r.probes) {
    const p = record(value, ['id', 'capturePosition', 'boxMin', 'boxMax', 'blendDistance', 'intensity', 'rgba16']);
    if (!semantic(p.id) || ids.has(p.id)) fail('Invalid or duplicate reflection volume identity.');
    ids.add(p.id);
    const at = tuple(p.capturePosition), low = tuple(p.boxMin), high = tuple(p.boxMax);
    if (low.some((v, i) => !(v < at[i]! && at[i]! < high[i]!))) fail('Capture position must be strictly inside a nonempty box.');
    const halfWidth = Math.min(...low.map((v, i) => (high[i]! - v) / 2));
    if (!finite(p.blendDistance, Number.MIN_VALUE, halfWidth) || Math.fround(p.blendDistance) <= 0 || !finite(p.intensity, 0, 4)) fail('Invalid reflection volume blend or intensity.');
    if (!Array.isArray(p.rgba16) || p.rgba16.length !== LIMITS.halfWords) fail('Incomplete Rgba16Float mip chain.');
    for (let i = 0; i < p.rgba16.length; i++) {
      const bits = p.rgba16[i];
      if (!Number.isInteger(bits) || bits < 0 || bits > 65535 || (bits & 0x7c00) === 0x7c00 || ((bits & 0x8000) && (bits & 0x7fff)) || (i % 4 === 3 && (bits & 0x7fff) > 0x3c00)) fail('Reflection HDR texels must be finite nonnegative RGB and alpha 0–1.');
    }
  }
  return input as NativeReflectionProbeResource;
}
export function readNativeReflectionProbeResource(text: string, catalog?: ReadonlyMap<string, RuntimeAssetReference>): NativeReflectionProbeResource {
  if (Buffer.byteLength(text) > LIMITS.fileBytes) throw new ProjectError('NATIVE_REFLECTION_PROBES_BUDGET', 'Reflection resource exceeds 8 MiB.');
  return parseNativeReflectionProbeResource(JSON.parse(text), catalog);
}
export function selectedReflectionProbes(object: Pick<SceneObjectDocument, 'components'>, catalog: ReadonlyMap<string, RuntimeAssetReference>): NativeReflectionProbes | undefined {
  const rows = object.components.filter(c => c.type === 'render:reflection-probes'), lights = object.components.filter(c => c.type === 'render:directional-light');
  if (rows.length > 1 || (rows.length && lights.length !== 1)) fail('Reflection probes require exactly one directional owner.');
  for (const row of rows) {
    const v = record(row.data, ['version', 'resource', 'intensity']);
    if (v.version !== 'native-reflection-probes/1' || !semantic(v.resource) || !finite(v.intensity, 0, 4)) fail('Invalid reflection binding.');
    const resource = catalog.get(v.resource);
    if (!resource) fail('Missing reflection resource.');
    record(resource, ['id', 'kind', 'sourceHash', 'projectPath']);
    if (resource.kind !== 'reflection-probes' || !path(resource.projectPath) || !resource.projectPath.endsWith('.reflection-probes.json') || !hash(resource.sourceHash)) fail('Invalid versioned reflection resource.');
    if (row.enabled) {
      if (!lights[0]!.enabled) fail('Enabled reflection probes require enabled directional owner.');
      return { version: 'native-reflection-probes/1', resource, intensity: v.intensity };
    }
  }
}
export function validateReflectionProbeSelection(scene: Pick<SceneDocument, 'space' | 'objects'>, resources: readonly RuntimeAssetReference[], rendering?: NativeRenderSelection): void {
  const bindings = scene.objects.flatMap(o => o.components.filter(c => c.type === 'render:reflection-probes'));
  if ((bindings.length || resources.some(r => r.kind === 'reflection-probes')) && rendering?.localReflections !== 'native-reflection-probes/1') throw new ProjectError('NATIVE_REFLECTION_PROBES_SELECTION_REQUIRED', 'Reflection declarations require explicit project10 localReflections selection.');
  if (bindings.length && (scene.space === '2d' || bindings.length > 1)) fail('At most one reflection binding in a 3D or mixed scene.');
  if (bindings.length && scene.objects.some(o => o.components.some(c => ['render:day-night', 'render:night-light', 'render:weather'].includes(c.type)))) throw new ProjectError('NATIVE_REFLECTION_PROBES_DYNAMIC_LIGHTING', 'Static captures cannot share a scene with dynamic lighting declarations.');
}
