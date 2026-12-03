import { createHash } from 'node:crypto';
import { getInstalledTypeScript } from './installed-typescript.ts';
import { ProjectError } from '../contracts/project.ts';
import { NativeCompileError, type NativeCompileDiagnostic } from '../contracts/native-compile-error.ts';

export type NativeModuleEmission = Readonly<{code: string; imports: readonly string[]}>;

/** Stores immutable emission only; caller still validates every project/source load. */
export class NativeModuleCompiler {
  readonly #cache = new Map<string, { emission: NativeModuleEmission; bytes: number }>();
  #bytes = 0;
  #compilations = 0;
  #hits = 0;
  #evictions = 0;
  readonly #maxEntries: number;
  readonly #maxBytes: number;
  constructor(maxEntries = 128, maxBytes = 8 * 1024 * 1024) {
    this.#maxEntries = maxEntries;
    this.#maxBytes = maxBytes;
    if (
      !Number.isSafeInteger(maxEntries) ||
      maxEntries < 1 ||
      maxEntries > 128 ||
      !Number.isSafeInteger(maxBytes) ||
      maxBytes < 1 ||
      maxBytes > 8 * 1024 * 1024
    )
      throw new ProjectError(
        'NATIVE_COMPILER_CACHE_LIMIT',
        'Invalid compiler cache budget.',
      );
  }
  get work() {
    return {
      compilations: this.#compilations,
      hits: this.#hits,
      evictions: this.#evictions,
      entries: this.#cache.size,
      chargedBytes: this.#bytes,
    };
  }
  compile(source: string, content: string): string {
    return this.compileWithImports(source, content).code;
  }
  compileWithImports(source: string, content: string): NativeModuleEmission {
    const installedTs = getInstalledTypeScript();
    const key = createHash('sha256')
      .update(
        JSON.stringify([
          'native-emission/2',
          installedTs.version,
          'ES2022',
          'CommonJS',
          true,
          source,
        ]),
      )
      .update('\0')
      .update(content)
      .digest('hex');
    const hit = this.#cache.get(key);
    if (hit) {
      this.#hits++;
      this.#cache.delete(key);
      this.#cache.set(key, hit);
      return hit.emission;
    }
    this.#compilations++;
    const imports = new Set<string>();
    const collectImports = (node: import('typescript').Node): void => {
      if (installedTs.isNotEmittedStatement(node)) return;
      const original = installedTs.getOriginalNode(node);
      const specifier = installedTs.isImportDeclaration(original) || installedTs.isExportDeclaration(original)
        ? original.moduleSpecifier
        : installedTs.isImportEqualsDeclaration(original) && installedTs.isExternalModuleReference(original.moduleReference)
          ? original.moduleReference.expression : undefined;
      if (specifier && installedTs.isStringLiteral(specifier)) imports.add(specifier.text);
      installedTs.forEachChild(node, collectImports);
    };
    const compiled = installedTs.transpileModule(content, {
      fileName: source,
      reportDiagnostics: true,
      // Inspect the completed CommonJS transform without altering any emission.
      // Original-node identity excludes authored/local require calls and erased types.
      transformers: {after: [() => file => {collectImports(file); return file;}]},
      compilerOptions: {
        target: installedTs.ScriptTarget.ES2022,
        module: installedTs.ModuleKind.CommonJS,
        strict: true,
      },
    });
    const errors =
      compiled.diagnostics?.filter(
        (d) => d.category === installedTs.DiagnosticCategory.Error,
      ) ?? [];
    if (errors.length) {
      const messages = errors.map((e) => installedTs.flattenDiagnosticMessageText(e.messageText, '\n'));
      function* diagnostics(): Iterable<NativeCompileDiagnostic> {
        for (const [index, error] of errors.entries()) {
          let location: NativeCompileDiagnostic['location'] = { status: 'UNAVAILABLE' };
          const start = error.start;
          const end = start === undefined ? undefined : start + (error.length ?? 0);
          if (error.file && start !== undefined && end !== undefined &&
              Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
              start >= 0 && end >= start && end <= error.file.text.length) {
            const from = error.file.getLineAndCharacterOfPosition(start);
            const to = error.file.getLineAndCharacterOfPosition(end);
            location = { status: 'AVAILABLE', line: from.line + 1, column: from.character + 1,
              endLine: to.line + 1, endColumn: to.character + 1 };
          }
          yield { path: source, code: `TS${error.code}`, message: messages[index]!,
            severity: 'error', source: 'typescript', location };
        }
      }
      throw new NativeCompileError(source, messages, diagnostics());
    }
    // Conservative UTF-16 string storage plus fixed entry/index overhead.
    const emission: NativeModuleEmission = Object.freeze({code: compiled.outputText, imports: Object.freeze([...imports])});
    const bytes = 2 * (key.length + emission.code.length + emission.imports.reduce((n, name) => n + name.length, 0))
      + 512 + 64 + 32 * emission.imports.length;
    if (bytes <= this.#maxBytes) {
      while (
        this.#cache.size >= this.#maxEntries ||
        this.#bytes + bytes > this.#maxBytes
      ) {
        const oldest = this.#cache.keys().next().value!;
        this.#bytes -= this.#cache.get(oldest)!.bytes;
        this.#cache.delete(oldest);
        this.#evictions++;
      }
      this.#cache.set(key, { emission, bytes });
      this.#bytes += bytes;
    }
    return emission;
  }
}

const shared = new NativeModuleCompiler();
export const compileNativeModule = (source: string, content: string) =>
  shared.compile(source, content);
export const nativeCompilerWork = () => shared.work;

export const compileNativeModuleWithImports = (source: string, content: string) =>
  shared.compileWithImports(source, content);
