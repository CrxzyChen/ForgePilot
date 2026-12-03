import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { walk } from './architecture-inventory.ts';

/** Includes erased types, exports and static loader calls; no text-only import scan. */
export type SourceImportEdge = { specifier: string; typeOnly: boolean };
export function sourceImportEdges(
  path: string,
  source = readFileSync(path, 'utf8'),
) {
  const imports: SourceImportEdge[] = [];
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const named = ts.isImportDeclaration(node)
          ? node.importClause?.namedBindings
          : node.exportClause;
        const typeOnly = ts.isImportDeclaration(node)
          ? Boolean(
              node.importClause?.isTypeOnly ||
              (!node.importClause?.name &&
                named &&
                ts.isNamedImports(named) &&
                named.elements.length > 0 &&
                named.elements.every((item) => item.isTypeOnly)),
            )
          : Boolean(
              node.isTypeOnly ||
              (named &&
                ts.isNamedExports(named) &&
                named.elements.length > 0 &&
                named.elements.every((item) => item.isTypeOnly)),
            );
        imports.push({ specifier: node.moduleSpecifier.text, typeOnly });
      }
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const expression = node.moduleReference.expression;
      assert(
        expression && ts.isStringLiteral(expression),
        `Nonliteral module loader: ${path}`,
      );
      imports.push({ specifier: expression.text, typeOnly: node.isTypeOnly });
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      imports.push({ specifier: node.argument.literal.text, typeOnly: true });
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      assert(
        node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]!),
        `Nonliteral module loader: ${path}`,
      );
      imports.push({
        specifier: (node.arguments[0] as ts.StringLiteral).text,
        typeOnly: false,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return imports;
}

export function sourceImports(path: string, source?: string) {
  return sourceImportEdges(path, source).map((edge) => edge.specifier);
}

export const sourceModuleKind = (path: string) =>
  /\.test\.(?:ts|tsx|js|mjs)$/u.test(path) ? 'colocated-test' : 'production';

/** Test-only dependencies are explicit and cannot become production imports. */
export function sourceBoundaryPolicy(domain: string, path: string) {
  const test =
    domain === 'validation' && sourceModuleKind(path) === 'colocated-test';
  return {
    kind: sourceModuleKind(path),
    additionalPrefixes: test ? ['studio/compiler/'] : [],
    allowsExternal(name: string, edge: SourceImportEdge) {
      if (
        test &&
        ['node:assert/strict', 'node:test', 'node:fs', 'node:path'].includes(
          name,
        )
      )
        return true;
      if (domain === 'sdk' && name === '@aigame/sdk') {
        // A recipe consumes the declaration installed with this same SDK, never
        // a second package or a runtime loader. Other domains get no exception.
        return (
          edge.typeOnly &&
          path.replaceAll('\\', '/').startsWith('sdk/game-sdk/') &&
          existsSync('sdk/game-sdk/game-sdk.d.ts')
        );
      }
      if (domain === 'compiler')
        return (
          name.startsWith('node:') ||
          name === 'typescript' ||
          name.startsWith('ajv/')
        );
      if (domain === 'host') return name.startsWith('node:');
      if (domain === 'presentation')
        return ['node:crypto', 'node:util'].includes(name);
      if (domain === 'validation')
        return name === 'ajv' || name.startsWith('ajv/');
      return false;
    },
  };
}

export function validateSourceBoundary(
  path: string,
  allowedPrefixes: string[],
  source?: string,
  allowedExternal: (name: string, edge: SourceImportEdge) => boolean = () =>
    false,
) {
  const imports = sourceImportEdges(path, source);
  for (const edge of imports) {
    const { specifier } = edge;
    if (!specifier.startsWith('.')) {
      assert(
        allowedExternal(specifier, edge),
        `Forbidden external dependency: ${path} -> ${specifier}`,
      );
      continue;
    }
    const target = relative(
      process.cwd(),
      resolve(dirname(path), specifier),
    ).replaceAll('\\', '/');
    assert(
      sourceModuleKind(path) !== 'production' ||
        sourceModuleKind(target) !== 'colocated-test',
      `Production dependency on test source: ${path} -> ${target}`,
    );
    assert(
      allowedPrefixes.some((prefix) => target.startsWith(prefix)),
      `Forbidden source dependency: ${path} -> ${target}`,
    );
    assert(existsSync(target), `Missing dependency: ${path} -> ${target}`);
  }
  return imports.length;
}

export function sourceModuleFiles(root: string) {
  return walk(root).filter((path) => /\.(?:ts|tsx|js|mjs)$/u.test(path));
}

export function validateCompilerBoundary() {
  let imports = 0;
  const files = sourceModuleFiles('studio/compiler');
  for (const file of files)
    imports += validateSourceBoundary(
      file,
      [
        'studio/compiler/',
        'studio/contracts/',
        'studio/engine-math/',
        'studio/resource-validation/',
        'sdk/game-sdk/',
        'schemas/',
      ],
      undefined,
      (name) =>
        name.startsWith('node:') ||
        name === 'typescript' ||
        name.startsWith('ajv/'),
    );
  for (const file of sourceModuleFiles('studio/engine-math'))
    imports += validateSourceBoundary(file, [
      'studio/engine-math/',
      'studio/contracts/',
    ]);
  for (const file of sourceModuleFiles('studio/resource-validation')) {
    const policy = sourceBoundaryPolicy('validation', file);
    imports += validateSourceBoundary(
      file,
      [
        'studio/resource-validation/',
        'studio/engine-math/',
        'studio/contracts/',
        'schemas/',
        ...policy.additionalPrefixes,
      ],
      undefined,
      policy.allowsExternal,
    );
  }
  return { files: files.length, imports, editorDependencies: 0 };
}
