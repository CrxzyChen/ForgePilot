import { ProjectError } from '../contracts/project.ts';

type ModuleImports = { source: string; imports: readonly string[] };

// Match guest module_loader::TickModules::resolve, without consulting disk.
export function resolveNativeModuleImport(source: string, name: string, registered: ReadonlySet<string>): string | undefined {
  if (Buffer.byteLength(name, 'utf8') > 4096 ||
      !(name.startsWith('./') || name.startsWith('../')) ||
      /[\\:?#]|\p{Cc}/u.test(name)) return undefined;
  const parts = source.split('/'); parts.pop();
  for (const part of name.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') { if (!parts.length) return undefined; parts.pop(); }
    else parts.push(part);
  }
  const path = parts.join('/');
  return [path, path + '.ts', path + '/index.ts'].find(candidate => registered.has(candidate));
}

/** Admission only: emission may be cached, but the selected module catalog is fresh. */
export function validateNativeModuleImports(modules: readonly ModuleImports[]): void {
  const registered = new Set(modules.map(entry => entry.source));
  for (const entry of modules) for (const specifier of entry.imports) {
    if (specifier === '@aigame/sdk' || resolveNativeModuleImport(entry.source, specifier, registered)) continue;
    throw new ProjectError('NATIVE_MODULE_IMPORT_UNAVAILABLE',
      `Static module import is not registered: ${entry.source}`, {
        source: entry.source, specifier: specifier.slice(0, 512),
        specifierUtf8Bytes: Buffer.byteLength(specifier, 'utf8'), truncated: specifier.length > 512,
      });
  }
}
