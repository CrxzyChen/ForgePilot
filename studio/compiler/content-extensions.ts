import { createHash } from 'node:crypto';
import { CONTENT_IMPORT_LIMITS, type ContentExtensionManifest, type ContentExtensionSelection,
  type ContentImportReceipt, type ImportedImage } from '../contracts/content-extension.ts';
import { ProjectError } from '../contracts/project.ts';

const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const fail = (code: string): never => { throw new ProjectError(code, 'Content extension contract rejected.'); };
type Decoder = (bytes: Uint8Array) => ImportedImage;
export type ContentExtensionToken = Readonly<ContentExtensionSelection & { generation: number }>;
type Entry = { manifest: ContentExtensionManifest; token: ContentExtensionToken; decode?: Decoder; active: boolean };

export function contentExtensionSelection(value: unknown): ContentExtensionSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('CONTENT_EXTENSION_SELECTION');
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 3 || Object.keys(v).some(k => !['id', 'revision', 'abi'].includes(k)) ||
      typeof v.id !== 'string' || v.id.length > 160 || !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_.-]*$/u.test(v.id) ||
      !Number.isSafeInteger(v.revision) || Number(v.revision) < 1 || Number(v.revision) > 65535)
    return fail('CONTENT_EXTENSION_SELECTION');
  if (v.abi !== 'content-image-import/1') return fail('CONTENT_EXTENSION_ABI');
  return Object.freeze({ id: v.id, revision: v.revision as number, abi: v.abi });
}

/** Trusted tool composition supplies code once. No dynamic imports or guest access.
 * A permission declaration is not a sandbox for arbitrary JavaScript. */
export class ContentExtensionRegistry {
  #entries = new Map<string, Entry>();
  #next = 1;
  #retired = false;
  #calling = false;
  install(value: ContentExtensionManifest, symbols: Readonly<Record<string, Decoder>>,
    grants: readonly string[]): ContentExtensionToken {
    if (this.#retired) return fail('CONTENT_EXTENSION_RETIRED');
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).length !== 8 || Object.keys(value).some(k =>
          !['version', 'id', 'revision', 'abi', 'symbol', 'license', 'mime', 'permissions'].includes(k)) ||
        value.version !== 'content-extension/1') return fail('CONTENT_EXTENSION_MANIFEST');
    const selection = contentExtensionSelection({ id: value.id, revision: value.revision, abi: value.abi });
    if (!['Apache-2.0', 'MIT', 'BSD-3-Clause'].includes(value.license)) return fail('CONTENT_EXTENSION_LICENSE');
    if (value.symbol !== 'decode_rgba8' || !symbols || Object.keys(symbols).length !== 1 ||
        !Object.hasOwn(symbols, value.symbol) || typeof symbols[value.symbol] !== 'function')
      return fail('CONTENT_EXTENSION_SYMBOL');
    if (typeof value.mime !== 'string' || value.mime.length > 80 || !/^image\/[a-z0-9][a-z0-9.+-]*$/u.test(value.mime))
      return fail('CONTENT_EXTENSION_FORMAT');
    if (!Array.isArray(value.permissions) || value.permissions.length !== 2 ||
        value.permissions[0] !== 'selected-bytes' || value.permissions[1] !== 'image-output' ||
        !Array.isArray(grants) || grants.length !== 2 || new Set(grants).size !== 2 ||
        !value.permissions.every(p => grants.includes(p))) return fail('CONTENT_EXTENSION_PERMISSION');
    const existing = this.#entries.get(value.id);
    if (existing) return fail(existing.manifest.revision === value.revision ?
      'CONTENT_EXTENSION_ALREADY_INSTALLED' : 'CONTENT_EXTENSION_VERSION_CONFLICT');
    if (this.#entries.size >= CONTENT_IMPORT_LIMITS.registrations || !Number.isSafeInteger(this.#next + 1))
      return fail('CONTENT_EXTENSION_CAPACITY');
    const manifest: ContentExtensionManifest = Object.freeze({ version: value.version, ...selection,
      symbol: value.symbol, license: value.license, mime: value.mime,
      permissions: Object.freeze(['selected-bytes', 'image-output'] as const) });
    const token = Object.freeze({ ...selection, generation: this.#next++ });
    this.#entries.set(value.id, { manifest, token, decode: symbols[value.symbol]!, active: true });
    return token;
  }
  #entry(token: ContentExtensionToken): Entry {
    const entry = token && this.#entries.get(token.id);
    if (this.#retired || !entry?.active || entry.token !== token) return fail('CONTENT_EXTENSION_RETIRED');
    return entry;
  }
  select(value: unknown, mime: string): ContentExtensionToken {
    const selection = contentExtensionSelection(value), entry = this.#entries.get(selection.id);
    if (this.#retired || !entry) return fail('CONTENT_EXTENSION_UNAVAILABLE');
    if (entry.manifest.revision !== selection.revision) return fail('CONTENT_EXTENSION_VERSION_CONFLICT');
    if (entry.manifest.abi !== selection.abi) return fail('CONTENT_EXTENSION_ABI');
    if (entry.manifest.mime !== mime) return fail('CONTENT_EXTENSION_FORMAT');
    return entry.token;
  }
  invoke(token: ContentExtensionToken, bytes: Uint8Array): { image: ImportedImage; receipt: ContentImportReceipt } {
    const entry = this.#entry(token);
    if (this.#calling) return fail('CONTENT_EXTENSION_BUSY');
    if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) ||
        !bytes.length || bytes.length > CONTENT_IMPORT_LIMITS.inputBytes) return fail('CONTENT_IMAGE_BUDGET');
    const source = Uint8Array.from(bytes), sourceSha256 = hash(source);
    this.#calling = true;
    try {
      const output = entry.decode!(source);
      this.#entry(token);
      if (!output || !Number.isInteger(output.width) || !Number.isInteger(output.height) ||
          output.width < 1 || output.height < 1 || output.width > CONTENT_IMPORT_LIMITS.dimension ||
          output.height > CONTENT_IMPORT_LIMITS.dimension || output.colorspace !== 'srgb' ||
          !(output.rgba instanceof Uint8Array) || !(output.rgba.buffer instanceof ArrayBuffer) ||
          output.rgba.byteLength !== output.width * output.height * 4 ||
          output.rgba.byteLength > CONTENT_IMPORT_LIMITS.decodedBytes) return fail('CONTENT_EXTENSION_OUTPUT');
      const image = Object.freeze({ width: output.width, height: output.height,
        colorspace: output.colorspace, rgba: Uint8Array.from(output.rgba) });
      return { image, receipt: Object.freeze({ version: 'content-import-receipt/1', extension: entry.manifest,
        manifestSha256: hash(JSON.stringify(entry.manifest)), generation: token.generation,
        sourceSha256, sourceBytes: bytes.length, rgbaSha256: hash(image.rgba), decodedBytes: image.rgba.length,
        width: image.width, height: image.height }) };
    } finally { this.#calling = false; }
  }
  uninstall(token: ContentExtensionToken): void {
    const entry = this.#entry(token); entry.active = false; entry.decode = undefined;
    this.#entries.delete(token.id);
  }
  retire(): void {
    for (const entry of this.#entries.values()) { entry.active = false; entry.decode = undefined; }
    this.#entries.clear(); this.#retired = true;
  }
  report() { return Object.freeze({ installed: this.#entries.size, activeCalls: Number(this.#calling), retired: this.#retired }); }
}
