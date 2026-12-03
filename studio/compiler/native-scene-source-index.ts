import { createHash } from 'node:crypto';
import { ProjectError } from '../contracts/project.ts';

// Cold compiler metadata. Package delivery binds it to admitted definitions;
// parsing this shape alone is not proof of a raw source or runtime binding.
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_ENTRIES = 257; // Entry plus the existing 256 catalog selections.
const FORMAT = 'native-scene-source-index/1';

export type NativeSceneSourceInput = {
  selection: string | null;
  path: string;
  bytes: Uint8Array;
};

export type NativeSceneSourceEntry = {
  selection: string | null;
  sceneId: string;
  path: string;
  sourceSha256: string;
};

export type NativeSceneSourceIndex = {
  format: typeof FORMAT;
  entries: NativeSceneSourceEntry[];
};

function invalid(): never {
  throw new ProjectError('NATIVE_SCENE_SOURCE_INVALID', 'Invalid scene source metadata.');
}

function budget(): never {
  throw new ProjectError('NATIVE_SCENE_SOURCE_BUDGET', 'Scene source metadata exceeds its budget.');
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function exact(value: Record<string, unknown>, keys: readonly string[]): void {
  const own = Object.keys(value);
  if (own.length !== keys.length || own.some((key) => !keys.includes(key))) invalid();
}

function semantic(value: unknown): string {
  if (typeof value !== 'string' || value.length > 256 ||
      !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(value)) invalid();
  return value;
}

function selection(value: unknown): string | null {
  return value === null ? null : semantic(value);
}

function sourcePath(value: unknown): string {
  if (typeof value !== 'string' || !value || value.includes('\\') || value.includes(':') ||
      value.split('/').some((part) => !part || part === '.' || part === '..')) invalid();
  for (const character of value) {
    const point = character.codePointAt(0)!;
    if (point < 32 || point === 127 || (point >= 0xd800 && point <= 0xdfff)) invalid();
  }
  return value;
}

function compare(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

function rows(value: unknown): unknown[] {
  if (!Array.isArray(value) || !value.length) invalid();
  if (value.length > MAX_ENTRIES) budget();
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) invalid();
  }
  return value;
}

function charge(entry: NativeSceneSourceEntry): number {
  return 128 + 6 * ((entry.selection?.length ?? 0) + entry.sceneId.length +
    entry.path.length + entry.sourceSha256.length);
}

/** Shape admission only; the owning compiler must bind metadata to admitted source. */
export function parseNativeSceneSourceIndex(value: unknown): NativeSceneSourceIndex {
  const root = object(value);
  exact(root, ['format', 'entries']);
  if (root.format !== FORMAT) invalid();
  let charged = 256;
  const entries = rows(root.entries).map((raw) => {
    const row = object(raw);
    exact(row, ['selection', 'sceneId', 'path', 'sourceSha256']);
    if (typeof row.path !== 'string' || typeof row.sourceSha256 !== 'string') invalid();
    const entry: NativeSceneSourceEntry = {
      selection: selection(row.selection), sceneId: semantic(row.sceneId),
      path: row.path, sourceSha256: row.sourceSha256,
    };
    charged += charge(entry);
    if (charged > MAX_BYTES) budget();
    sourcePath(entry.path);
    if (!/^[a-f0-9]{64}$/u.test(entry.sourceSha256)) invalid();
    return entry;
  });
  if (entries[0]!.selection !== null) invalid();
  for (let i = 1; i < entries.length; i++) {
    if (compare(entries[i - 1]!.selection, entries[i]!.selection) >= 0) invalid();
  }
  return { format: FORMAT, entries };
}

/** No I/O, live world access, history or default runtime registration. */
export function buildNativeSceneSourceIndex(
  sources: readonly NativeSceneSourceInput[],
): NativeSceneSourceIndex {
  let charged = 256;
  const seen = new Set<string | null>();
  const entries = rows(sources).map((raw) => {
    const input = object(raw);
    exact(input, ['selection', 'path', 'bytes']);
    const key = selection(input.selection);
    if (seen.has(key)) invalid();
    seen.add(key);
    if (typeof input.path !== 'string') invalid();
    // Bound untrusted metadata before escaping/serializing any strings.
    if (charged + 128 + 6 * (input.path.length + (key?.length ?? 0) + 64) > MAX_BYTES) budget();
    const path = sourcePath(input.path);
    if (!(input.bytes instanceof Uint8Array)) invalid();
    if (input.bytes.byteLength > MAX_BYTES) budget();
    const snapshot = Uint8Array.from(input.bytes);
    let scene: Record<string, unknown>;
    try {
      scene = object(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(snapshot)));
    } catch {
      invalid();
    }
    if (scene.schemaVersion !== '2.0.0-alpha.1') invalid();
    const entry: NativeSceneSourceEntry = {
      selection: key, sceneId: semantic(scene.id), path,
      sourceSha256: createHash('sha256').update(snapshot).digest('hex'),
    };
    charged += charge(entry);
    if (charged > MAX_BYTES) budget();
    return entry;
  });
  entries.sort((a, b) => compare(a.selection, b.selection));
  return parseNativeSceneSourceIndex({ format: FORMAT, entries });
}

/** Both selection and scene identity must match; aliases never become fallback. */
export function findNativeSceneSource(
  index: unknown,
  selected: string | null,
  sceneId: string,
): NativeSceneSourceEntry {
  const key = selection(selected), id = semantic(sceneId);
  const entry = parseNativeSceneSourceIndex(index).entries.find((row) => row.selection === key);
  if (!entry) {
    throw new ProjectError('NATIVE_SCENE_SOURCE_UNAVAILABLE', 'Scene source selection is unavailable.');
  }
  if (entry.sceneId !== id) {
    throw new ProjectError('NATIVE_SCENE_SOURCE_STALE', 'Scene source identity has changed.');
  }
  return entry;
}
