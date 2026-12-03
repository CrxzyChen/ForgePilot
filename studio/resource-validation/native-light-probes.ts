import type { SceneDocument, SceneObjectDocument } from '../contracts/scene-documents.ts';
import type { RuntimeAssetReference } from '../contracts/runtime-session-protocol.ts';
import type { NativeRenderSelection } from '../contracts/native-render-project.ts';
import { LIGHT_PROBES_LIMITS, type NativeLightProbes, type NativeLightProbeResource } from '../contracts/native-light-probes.ts';
import { ProjectError } from '../contracts/project.ts';

const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const semantic = (v: unknown): v is string => typeof v === 'string' && v.length <= 256 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const path = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 1024 && !/[\\:]/u.test(v) && !/\p{Cc}/u.test(v) && v.split('/').every(p => p && p !== '.' && p !== '..');
const finite = (v: unknown, low: number, high: number): v is number => typeof v === 'number' && Number.isFinite(v) && Number.isFinite(Math.fround(v)) && v >= low && v <= high;
function fail(message: string): never { throw new ProjectError('NATIVE_LIGHT_PROBES_INVALID', message); }
function record(v: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('Expected light probe record.');
  const row = v as Record<string, unknown>;
  if (required.some(k => !Object.hasOwn(row, k)) || Object.keys(row).some(k => !required.includes(k) && !optional.includes(k))) fail('Unknown or missing light probe field.');
  return row;
}
function tuple(v: unknown, size: number, low: number, high: number): number[] {
  if (!Array.isArray(v) || v.length !== size || !v.every(n => finite(n, low, high))) fail('Invalid finite light probe tuple.');
  return v as number[];
}
function dependency(v: unknown): RuntimeAssetReference {
  const r = record(v, ['id','kind','sourceHash','projectPath'], ['derivedHash','variant']);
  if (!semantic(r.id) || !hash(r.sourceHash) || (r.derivedHash !== undefined && !hash(r.derivedHash)) ||
    (Object.hasOwn(r, 'variant') && (typeof r.variant !== 'string' || new TextEncoder().encode(r.variant).byteLength > 256)) || !path(r.projectPath) ||
    !(r.kind === 'mesh' ? /\.(obj|glb)$/iu.test(r.projectPath) : r.kind === 'image' && /\.(png|jpe?g)$/iu.test(r.projectPath))) fail('Probe dependencies must be versioned mesh/image resources.');
  return r as RuntimeAssetReference;
}
export function sameLightProbeResource(a: RuntimeAssetReference, b: RuntimeAssetReference): boolean {
  return ['id','kind','sourceHash','derivedHash','projectPath','variant'].every(k => a[k as keyof RuntimeAssetReference] === b[k as keyof RuntimeAssetReference]);
}
/** Shape and dependency admission only; the native compiler verifies scene contributor and lighting signatures. */
export function parseNativeLightProbeResource(input: unknown, catalog?: ReadonlyMap<string, RuntimeAssetReference>): NativeLightProbeResource {
  const v = record(input, ['version','bakerVersion','source','grid','coefficients','visibility','valid']);
  if (v.version !== 'native-light-probes-resource/1' || v.bakerVersion !== 'light-probes-cpu/1') fail('Unsupported light probe resource or baker version.');
  const source = record(v.source, ['contributors','lightingHash','dependencies']);
  if (!hash(source.lightingHash) || !Array.isArray(source.contributors) || source.contributors.length > LIGHT_PROBES_LIMITS.contributors || !Array.isArray(source.dependencies) || source.dependencies.length > LIGHT_PROBES_LIMITS.dependencies) fail('Invalid or oversized probe source.');
  const ids = new Set<string>();
  for (const entry of source.contributors as unknown[]) {
    const contributor = record(entry, ['id','signature']);
    if (!semantic(contributor.id) || !hash(contributor.signature) || ids.has(contributor.id)) fail('Invalid or duplicate static contributor.');
    ids.add(contributor.id);
  }
  ids.clear();
  for (const entry of source.dependencies as unknown[]) {
    const dep = dependency(entry);
    if (ids.has(dep.id)) fail('Duplicate probe dependency.');
    ids.add(dep.id);
    if (catalog) {
      const admitted = catalog.get(dep.id);
      if (!admitted || !sameLightProbeResource(dep, admitted)) throw new ProjectError('NATIVE_LIGHT_PROBES_DEPENDENCY_MISMATCH', `Probe dependency differs: ${dep.id}`);
    }
  }
  const grid = record(v.grid, ['origin','spacing','counts']);
  const origin = tuple(grid.origin, 3, -100000, 100000), spacing = tuple(grid.spacing, 3, 0.1, 100), counts = tuple(grid.counts, 3, 2, 16);
  if (!counts.every(Number.isInteger)) fail('Probe grid counts must be integers.');
  const count = counts.reduce((a,b) => a*b, 1);
  if (count > LIGHT_PROBES_LIMITS.probes || origin.some((n,i) => !finite(n + spacing[i]! * (counts[i]! - 1), -100000, 100000))) fail('Probe grid exceeds bounds or capacity.');
  if (!Array.isArray(v.coefficients) || v.coefficients.length !== count) fail('Probe coefficient count differs from grid.');
  for (const coefficients of v.coefficients as unknown[]) {
    if (!Array.isArray(coefficients) || coefficients.length !== 9) fail('Expected nine RGB SH coefficients per probe.');
    for (const rgb of coefficients as unknown[]) tuple(rgb, 3, -65504, 65504);
  }
  const visibility = record(v.visibility, ['resolution','range','moments']);
  if (visibility.resolution !== 8 || !finite(visibility.range, Number.MIN_VALUE, 100000) || Math.fround(visibility.range) <= 0 || !Array.isArray(visibility.moments) || visibility.moments.length !== count) fail('Invalid probe visibility envelope.');
  for (const moments of visibility.moments as unknown[]) {
    if (!Array.isArray(moments) || moments.length !== 64) fail('Expected 64 visibility moments per probe.');
    for (const entry of moments as unknown[]) {
      const [mean, second] = tuple(entry, 2, 0, 1);
      if (Math.fround(second!) + 1e-6 < Math.fround(mean!) * Math.fround(mean!)) fail('Visibility second moment is below the squared mean.');
    }
  }
  if (!Array.isArray(v.valid) || v.valid.length !== count || v.valid.some(n => typeof n !== 'boolean')) fail('Probe validity count differs from grid.');
  return input as NativeLightProbeResource;
}
export function readNativeLightProbeResource(text: string, catalog?: ReadonlyMap<string, RuntimeAssetReference>): NativeLightProbeResource {
  if (Buffer.byteLength(text) > LIGHT_PROBES_LIMITS.fileBytes) throw new ProjectError('NATIVE_LIGHT_PROBES_BUDGET', 'Light probe resource exceeds 4 MiB.');
  return parseNativeLightProbeResource(JSON.parse(text), catalog);
}
export function selectedLightProbes(object: Pick<SceneObjectDocument, 'components'>, catalog: ReadonlyMap<string, RuntimeAssetReference>): NativeLightProbes | undefined {
  const rows = object.components.filter(c => c.type === 'render:light-probes'), lights = object.components.filter(c => c.type === 'render:directional-light');
  if (rows.length > 1 || (rows.length && lights.length !== 1)) fail('Light probes require one directional owner and at most one binding.');
  for (const row of rows) {
    const value = record(row.data, ['version','resource','intensity']);
    if (value.version !== 'native-light-probes/1' || !semantic(value.resource) || !finite(value.intensity, 0, 4)) fail('Invalid light probe binding.');
    const resource = catalog.get(value.resource as string);
    if (!resource) fail('Missing or invalid versioned light probe resource.');
    record(resource, ['id','kind','sourceHash','projectPath']);
    if (!semantic(resource.id) || resource.kind !== 'light-probes' || !path(resource.projectPath) || !resource.projectPath.endsWith('.light-probes.json') || !hash(resource.sourceHash)) fail('Missing or invalid versioned light probe resource.');
    if (row.enabled) {
      if (!lights[0]!.enabled) fail('Enabled light probes require an enabled directional owner.');
      return { version:'native-light-probes/1', resource:resource!, intensity:value.intensity as number };
    }
  }
}
/** Fixed bakes cannot become stale when a currently disabled weather component is enabled. */
export function validateLightProbeSelection(scene: Pick<SceneDocument, 'space'|'objects'>, resources: readonly RuntimeAssetReference[], rendering?: NativeRenderSelection): void {
  const bindings = scene.objects.flatMap(o => o.components.filter(c => c.type === 'render:light-probes'));
  const present = bindings.length > 0 || resources.some(r => r.kind === 'light-probes');
  if (present && rendering?.lightProbes !== 'native-light-probes/1') throw new ProjectError('NATIVE_LIGHT_PROBES_SELECTION_REQUIRED', 'Light probe components/resources require explicit native-light-probes/1 selection.');
  if (bindings.length && (scene.space === '2d' || bindings.length > 1)) fail('At most one light probe binding in a 3D or mixed scene.');
  if (bindings.length && scene.objects.some(o => o.components.some(c => c.type === 'render:day-night' || c.type === 'render:weather'))) throw new ProjectError('NATIVE_LIGHT_PROBES_DYNAMIC_LIGHTING', 'Static light probes cannot share a scene with day/night or weather components.');
}
