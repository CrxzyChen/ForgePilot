import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { getInstalledTypeScript } from '../compiler/installed-typescript.ts';
import { referenceSourceFileHash } from './reference-source-hash.ts';
import { createDiagnosticReturnAdmission } from './diagnostic-return-admission.ts';
import { createProjectReferenceGraph, projectSymbolKey } from './project-reference-graph.ts';

export type ProjectDiagnostic = {
  path: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  source: 'typescript' | 'json' | 'wgsl';
};

export type ProjectSearchMatch = {
  path: string;
  line: number;
  column: number;
  length: number;
  preview: string;
};

export type ProjectSymbolKind =
  | 'scene'
  | 'object'
  | 'component'
  | 'component-type'
  | 'script'
  | 'module'
  | 'system'
  | 'command'
  | 'event'
  | 'schema';

export type ProjectSymbol = {
  key: string;
  kind: ProjectSymbolKind;
  id: string;
  label: string;
  path: string;
  line: number;
  column: number;
};

export type ProjectReference = {
  from: string;
  to: string;
  relation:
    | 'contains'
    | 'instance-of'
    | 'binds-script'
    | 'declares-source'
    | 'uses-module'
    | 'queries-component'
    | 'uses-message'
    | 'validates-with';
};

export type ProjectReferenceIndex = {
  symbols: ProjectSymbol[];
  references: ProjectReference[];
};

const EXCLUDED = new Set(['.git', '.aigame', 'node_modules', 'dist', 'out']);
const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.json',
  '.wgsl',
  '.md',
  '.txt',
  '.toml',
  '.css',
  '.html',
]);

function position(
  source: string,
  offset: number,
): { line: number; column: number } {
  const before = source.slice(0, offset);
  const lines = before.split('\n');
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 };
}

/** Invocation-owned index of the actual read text, never a path/mtime cache.
 * Newlines are scanned once; each symbol/match then costs a binary search.
 * Offsets and columns remain UTF-16, including the CR in CRLF source text. */
function indexSourceLines(source: string) {
  const starts = [0];
  for (
    let at = source.indexOf('\n');
    at !== -1;
    at = source.indexOf('\n', at + 1)
  )
    starts.push(at + 1);
  return {
    position(offset: number) {
      let lo = 0,
        hi = starts.length;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1;
        if (starts[mid]! <= offset) lo = mid;
        else hi = mid;
      }
      return { line: lo + 1, column: offset - starts[lo]! + 1 };
    },
    preview(line: number) {
      return source
        .slice(starts[line - 1], starts[line] ?? source.length)
        .trim()
        .slice(0, 240);
    },
  };
}

// One project-owned entry: bounded path metadata and serialized flat DTO only.
// Every query still enumerates files and hashes actual read text, never mtime/size.
const REFERENCE_CACHE_PATHS = 512;
const REFERENCE_CACHE_CHARS = 1024 * 1024;
type ReferenceInput = { path: string; exists?: boolean; hash?: string };
type ReferenceCache = { files: string[]; inputs: ReferenceInput[]; serialized: string };
const referenceSourceHash = (source: string) => createHash('sha256').update(source).digest('hex');

export class StudioLanguageService {
  #referenceCache: ReferenceCache | undefined;
  #referenceScratch: Uint8Array | undefined;
  readonly #root: string;

  constructor(projectRoot: string) {
    this.#root = resolve(projectRoot);
  }

  search(query: string, paths?: string[]): ProjectSearchMatch[] {
    if (!query) return [];
    const selected = paths ? new Set(paths) : null;
    const matches: ProjectSearchMatch[] = [];
    for (const path of this.#textFiles()) {
      if (selected && !selected.has(path)) continue;
      const source = readFileSync(join(this.#root, path), 'utf8');
      const lines = indexSourceLines(source);
      let offset = 0;
      while (matches.length < 5_000) {
        const index = source.indexOf(query, offset);
        if (index < 0) break;
        const location = lines.position(index);
        matches.push({
          path,
          line: location.line,
          column: location.column,
          length: query.length,
          preview: lines.preview(location.line),
        });
        offset = index + Math.max(1, query.length);
      }
    }
    return matches;
  }

  diagnostics(path?: string): ProjectDiagnostic[] {
    const files = path ? [path] : this.#textFiles();
    const result: ProjectDiagnostic[] = [];
    const admit = createDiagnosticReturnAdmission();
    for (const projectPath of files)
      for (const diagnostic of this.#diagnose(projectPath)) {
        admit(diagnostic);
        result.push(diagnostic);
      }
    return result;
  }

  references(
    filter: { id?: string; path?: string } = {},
  ): ProjectReferenceIndex {
    const index = this.#referenceIndex();
    return filter.id === undefined && filter.path === undefined
      ? index : createProjectReferenceGraph(index).select(filter);
  }

  #referenceIndex(): ProjectReferenceIndex {
    const files = this.#textFiles();
    const previous = this.#referenceCache;
    this.#referenceCache = undefined;
    if (previous && files.length === previous.files.length &&
        files.every((path, i) => path === previous.files[i])) {
      try {
        const current = previous.inputs.every(input => {
          const absolute = join(this.#root, input.path);
          if (input.exists !== undefined && existsSync(absolute) !== input.exists)
            return false;
          return input.hash === undefined || referenceSourceFileHash(
            absolute, this.#referenceScratch ??= new Uint8Array(65536),
          ) === input.hash;
        });
        if (current) {
          this.#referenceCache = previous;
          return JSON.parse(previous.serialized) as ProjectReferenceIndex;
        }
      } catch {
        // Rebuild through the original read/error paths; never serve a stale index.
      }
    }
    const inputs = new Map<string, ReferenceInput>();
    let cacheable = files.length <= REFERENCE_CACHE_PATHS;
    const record = (path: string, field: 'exists' | 'hash', value: boolean | string) => {
      if (!cacheable) return;
      const previous = inputs.get(path);
      if (previous?.[field] !== undefined && previous[field] !== value) {
        cacheable = false;
        return;
      }
      inputs.set(path, { ...previous, path, [field]: value });
      if (inputs.size > REFERENCE_CACHE_PATHS) {
        cacheable = false;
        inputs.clear();
      }
    };
    const sourceExists = (path: string) => {
      const exists = existsSync(join(this.#root, path));
      record(path, 'exists', exists);
      return exists;
    };
    const readSource = (path: string) => {
      try {
        const source = readFileSync(join(this.#root, path), 'utf8');
        if (inputs.get(path)?.exists === false) cacheable = false;
        if (cacheable) record(path, 'hash', referenceSourceHash(source));
        return source;
      } catch (error) {
        cacheable = false;
        throw error;
      }
    };
    const parseSource = (source: string): unknown => {
      try { return JSON.parse(source); }
      catch (error) { cacheable = false; throw error; }
    };
    const index = this.#buildReferenceIndex(files, sourceExists, readSource, parseSource);
    const paths = [...inputs.values()];
    // Serialize only the typed flat DTO. Legacy malformed values keep their original
    // behavior rather than being changed by JSON's nonfinite/undefined conversion.
    if (cacheable && index.symbols.every(s => typeof s.id === 'string' && typeof s.label === 'string') &&
        files.reduce((n, path) => n + path.length, 0) + paths.reduce((n, input) => n + input.path.length, 0) <= REFERENCE_CACHE_CHARS) {
      const serialized = JSON.stringify(index);
      if (serialized.length <= REFERENCE_CACHE_CHARS)
        this.#referenceCache = { files, inputs: paths, serialized };
    }
    return index;
  }

  #buildReferenceIndex(
    files: string[],
    sourceExists: (path: string) => boolean,
    readSource: (path: string) => string,
    parseSource: (source: string) => unknown,
  ): ProjectReferenceIndex {
    const symbols = new Map<string, ProjectSymbol>();
    const references: ProjectReference[] = [];
    const referenceKeys = new Set<string>();
    const positions = new Map<string, ReturnType<typeof indexSourceLines>>();
    const add = (
      kind: ProjectSymbolKind,
      id: string,
      label: string,
      path: string,
      source: string,
    ) => {
      let lines = positions.get(source);
      if (!lines) {
        lines = indexSourceLines(source);
        positions.set(source, lines);
      }
      const location = lines.position(
        Math.max(0, source.indexOf(JSON.stringify(id))),
      );
      const key = projectSymbolKey(kind, id, path);
      symbols.set(key, { key, kind, id, label, path, ...location });
      return key;
    };
    const edge = (
      from: string,
      to: string,
      relation: ProjectReference['relation'],
    ) => {
      const key = JSON.stringify([from, to, relation]);
      if (referenceKeys.has(key)) return;
      referenceKeys.add(key);
      references.push({ from, to, relation });
    };

    for (const path of files.filter(
      (candidate) =>
        (candidate.startsWith('scenes/') || candidate.startsWith('prefabs/')) &&
        candidate.endsWith('.json'),
    )) {
      const source = readSource(path);
      let document: {
        id?: string;
        name?: string;
        objects?: Array<Record<string, unknown>>;
      };
      try {
        document = parseSource(source) as typeof document;
      } catch {
        continue;
      }
      if (!document.id || !Array.isArray(document.objects)) continue;
      const sceneKey = add(
        'scene',
        document.id,
        document.name ?? document.id,
        path,
        source,
      );
      for (const value of document.objects) {
        if (typeof value.id !== 'string') continue;
        const objectKey = add(
          'object',
          value.id,
          typeof value.name === 'string' ? value.name : value.id,
          path,
          source,
        );
        edge(sceneKey, objectKey, 'contains');
        const components = Array.isArray(value.components)
          ? value.components
          : [];
        for (const component of components) {
          if (
            !component ||
            typeof component !== 'object' ||
            Array.isArray(component)
          )
            continue;
          const item = component as Record<string, unknown>;
          if (typeof item.id !== 'string' || typeof item.type !== 'string')
            continue;
          const componentKey = add(
            'component',
            item.id,
            item.type,
            path,
            source,
          );
          const typeKey = `component-type:${item.type}`;
          if (!symbols.has(typeKey))
            add('component-type', item.type, item.type, path, source);
          edge(objectKey, componentKey, 'contains');
          edge(componentKey, typeKey, 'instance-of');
          const data =
            item.data &&
            typeof item.data === 'object' &&
            !Array.isArray(item.data)
              ? (item.data as Record<string, unknown>)
              : {};
          if (item.type === 'core:script' && typeof data.path === 'string') {
            const scriptKey = `script:${data.path}`;
            if (!symbols.has(scriptKey)) {
              const scriptSource = sourceExists(data.path)
                ? readSource(data.path)
                : '';
              add(
                'script',
                data.path,
                data.path.split('/').at(-1) ?? data.path,
                data.path,
                scriptSource,
              );
            }
            edge(componentKey, scriptKey, 'binds-script');
          }
        }
      }
    }

    const componentPath = 'capabilities/components.json';
    if (sourceExists(componentPath)) {
      const source = readSource(componentPath);
      try {
        const document = parseSource(source) as {
          components?: Array<{ type?: string; label?: string }>;
        };
        for (const component of document.components ?? []) {
          if (typeof component.type === 'string') {
            add(
              'component-type',
              component.type,
              component.label ?? component.type,
              componentPath,
              source,
            );
          }
        }
      } catch {
        /* diagnostics report malformed JSON separately */
      }
    }

    const runtimePath = 'scripts/runtime.json';
    if (sourceExists(runtimePath)) {
      const source = readSource(runtimePath);
      try {
        const runtime = parseSource(source) as {
          modules?: Array<{ id?: string; source?: string }>;
          systems?: Array<{ id?: string; module?: string; query?: string[] }>;
          commands?: Array<{ id?: string; payloadSchema?: string }>;
          events?: Array<{ id?: string; payloadSchema?: string }>;
        };
        for (const declaration of runtime.modules ?? []) {
          if (
            typeof declaration.id !== 'string' ||
            typeof declaration.source !== 'string'
          )
            continue;
          const moduleKey = add(
            'module',
            declaration.id,
            declaration.id,
            runtimePath,
            source,
          );
          const scriptKey = `script:${declaration.source}`;
          if (!symbols.has(scriptKey)) {
            const scriptSource = sourceExists(declaration.source)
              ? readSource(declaration.source)
              : '';
            add(
              'script',
              declaration.source,
              declaration.source.split('/').at(-1) ?? declaration.source,
              declaration.source,
              scriptSource,
            );
          }
          edge(moduleKey, scriptKey, 'declares-source');
        }
        for (const system of runtime.systems ?? []) {
          if (
            typeof system.id !== 'string' ||
            typeof system.module !== 'string'
          )
            continue;
          const systemKey = add(
            'system',
            system.id,
            system.id,
            runtimePath,
            source,
          );
          edge(systemKey, `module:${system.module}`, 'uses-module');
          for (const type of system.query ?? []) {
            const typeKey = `component-type:${type}`;
            if (!symbols.has(typeKey))
              add('component-type', type, type, runtimePath, source);
            edge(systemKey, typeKey, 'queries-component');
          }
        }
        for (const [kind, declarations] of [
          ['command', runtime.commands ?? []],
          ['event', runtime.events ?? []],
        ] as const) {
          for (const declaration of declarations) {
            if (
              typeof declaration.id !== 'string' ||
              typeof declaration.payloadSchema !== 'string'
            )
              continue;
            const declarationKey = add(
              kind,
              declaration.id,
              declaration.id,
              runtimePath,
              source,
            );
            const schemaKey = `schema:${declaration.payloadSchema}`;
            if (!symbols.has(schemaKey)) {
              const schemaSource = sourceExists(declaration.payloadSchema)
                ? readSource(declaration.payloadSchema)
                : '';
              add(
                'schema',
                declaration.payloadSchema,
                declaration.payloadSchema.split('/').at(-1) ??
                  declaration.payloadSchema,
                declaration.payloadSchema,
                schemaSource,
              );
            }
            edge(declarationKey, schemaKey, 'validates-with');
            for (const script of symbols.values()) {
              if (
                script.kind === 'script' &&
                sourceExists(script.path) &&
                readSource(script.path).includes(
                  declaration.id,
                )
              ) {
                edge(script.key, declarationKey, 'uses-message');
              }
            }
          }
        }
      } catch {
        /* diagnostics report malformed JSON separately */
      }
    }

    const orderedSymbols = [...symbols.values()].sort(
      (left, right) =>
        left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id) || left.path.localeCompare(right.path),
    );
    return { symbols: orderedSymbols, references };
  }

  /** Stop mapping remaining rows when the consumer rejects the result budget. */
  *#diagnose(path: string): Generator<ProjectDiagnostic> {
    const absolute = resolve(this.#root, path);
    if (
      absolute !== this.#root &&
      !absolute.startsWith(`${this.#root}\\`) &&
      !absolute.startsWith(`${this.#root}/`)
    )
      return;
    if (!existsSync(absolute) || !statSync(absolute).isFile()) return;
    const source = readFileSync(absolute, 'utf8');
    const extension = extname(path).toLowerCase();
    if (extension === '.ts' || extension === '.tsx') {
      if (path.endsWith('.d.ts')) return;
      const installedTs = getInstalledTypeScript();
      const output = installedTs.transpileModule(source, {
        fileName: path,
        reportDiagnostics: true,
        compilerOptions: {
          target: installedTs.ScriptTarget.ES2022,
          module: installedTs.ModuleKind.ESNext,
          strict: true,
          noEmitOnError: false,
        },
      });
      for (const diagnostic of output.diagnostics ?? []) {
        const start = position(source, diagnostic.start ?? 0);
        const end = position(
          source,
          (diagnostic.start ?? 0) + (diagnostic.length ?? 1),
        );
        yield {
          path,
          line: start.line,
          column: start.column,
          endLine: end.line,
          endColumn: end.column,
          severity:
            diagnostic.category === installedTs.DiagnosticCategory.Warning
              ? 'warning'
              : 'error',
          code: `TS${diagnostic.code}`,
          message: installedTs.flattenDiagnosticMessageText(
            diagnostic.messageText,
            '\n',
          ),
          source: 'typescript' as const,
        };
      }
      return;
    }
    if (extension === '.json') {
      try {
        JSON.parse(source);
        return;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const installedTs = getInstalledTypeScript();
        const parsed = installedTs.parseConfigFileTextToJson(path, source);
        const diagnostic = parsed.error;
        const explicit = /line (\d+) column (\d+)/iu.exec(message);
        const offset =
          diagnostic?.start ??
          Number(/position (\d+)/iu.exec(message)?.[1] ?? 0);
        const start = explicit
          ? { line: Number(explicit[1]), column: Number(explicit[2]) }
          : position(source, offset);
        yield {
          path,
          line: start.line,
          column: start.column,
          endLine: start.line,
          endColumn: start.column + 1,
          severity: 'error',
          code: diagnostic ? `JSON${diagnostic.code}` : 'JSON_PARSE_ERROR',
          message: diagnostic
            ? installedTs.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
            : message,
          source: 'json',
        };
        return;
      }
    }
    if (extension === '.wgsl') {
      const stack: Array<{ token: string; offset: number }> = [];
      const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
      for (let offset = 0; offset < source.length; offset += 1) {
        const token = source[offset]!;
        if ('([{'.includes(token)) stack.push({ token, offset });
        if (')]}'.includes(token)) {
          const opening = stack.pop();
          if (!opening || opening.token !== pairs[token]) {
            const start = position(source, offset);
            yield {
              path,
              line: start.line,
              column: start.column,
              endLine: start.line,
              endColumn: start.column + 1,
              severity: 'error',
              code: 'WGSL_UNBALANCED_DELIMITER',
              message: `Unexpected ${token}`,
              source: 'wgsl',
            };
            return;
          }
        }
      }
      if (stack.length > 0) {
        const opening = stack.at(-1)!;
        const start = position(source, opening.offset);
        yield {
          path,
          line: start.line,
          column: start.column,
          endLine: start.line,
          endColumn: start.column + 1,
          severity: 'error',
          code: 'WGSL_UNCLOSED_DELIMITER',
          message: `Unclosed ${opening.token}`,
          source: 'wgsl',
        };
        return;
      }
    }
    return;
  }

  #textFiles(): string[] {
    // Enumerate fresh on every call, but accumulate into one invocation-owned
    // list. Entry names already provide the relative path; no root re-resolution
    // or intermediate array is needed for each file and directory.
    const files: string[] = [];
    const walk = (directory: string, prefix: string): void => {
      // The root is resolved and readdir supplies single native entry names.
      // Only this traversal joins trusted segments; caller paths still use join.
      const nativePrefix = directory.endsWith(sep) ? directory : directory + sep;
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (EXCLUDED.has(entry.name)) continue;
          walk(nativePrefix + entry.name, prefix + entry.name + '/');
          continue;
        }
        if (!TEXT_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
        if (statSync(nativePrefix + entry.name).size > 4 * 1024 * 1024) continue;
        files.push((prefix + entry.name).replaceAll('\\', '/'));
      }
    };
    walk(this.#root, '');
    return files.sort();
  }
}
