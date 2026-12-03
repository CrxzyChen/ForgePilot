import ts from 'typescript';
import { relative, resolve } from 'node:path';

const portable = (path) => path.replaceAll('\\', '/');
/** Resolve source dependencies with the project's TS alias and JS-to-TS rules. */
export function scanModules(sources, root = process.cwd()) {
  const files = new Map(
    [...sources].map(([path, text]) => [portable(resolve(root, path)), text]),
  );
  const options = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    allowJs: true,
    resolveJsonModule: true,
    baseUrl: root,
    paths: { '@/*': ['./*'] },
  };
  const host = {
    ...ts.sys,
    fileExists: (path) => files.has(portable(path)) || ts.sys.fileExists(path),
    readFile: (path) => files.get(portable(path)) ?? ts.sys.readFile(path),
    directoryExists: (path) =>
      [...files.keys()].some((file) => file.startsWith(portable(path) + '/')) ||
      ts.sys.directoryExists(path),
  };
  const edges = [],
    unresolved = [],
    dynamicSites = [];
  for (const [path, text] of sources) {
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    const add = (node, specifier, typeOnly = false, kind = 'import') => {
      const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (specifier === null) {
        dynamicSites.push({
          file: path,
          line,
          kind,
          expression: node.getText(file),
        });
        return;
      }
      const resolved = ts.resolveModuleName(
        specifier,
        resolve(root, path),
        options,
        host,
      ).resolvedModule;
      const local = specifier.startsWith('.') || specifier.startsWith('@/');
      if (local && !resolved) {
        unresolved.push({ file: path, line, specifier });
        return;
      }
      edges.push({
        from: path,
        to:
          resolved && !resolved.isExternalLibraryImport
            ? portable(relative(root, resolved.resolvedFileName))
            : specifier,
        line,
        kind,
        typeOnly,
      });
    };
    const literal = (node) =>
      node &&
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        ? node.text
        : null;
    function visit(node) {
      if (ts.isImportDeclaration(node)) {
        const clause = node.importClause,
          bindings = clause?.namedBindings;
        const typeOnly =
          clause?.phaseModifier === ts.SyntaxKind.TypeKeyword ||
          !!(
            bindings &&
            ts.isNamedImports(bindings) &&
            !clause.name &&
            bindings.elements.length &&
            bindings.elements.every((e) => e.isTypeOnly)
          );
        add(node, literal(node.moduleSpecifier), typeOnly);
      } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        const typeOnly =
          node.isTypeOnly ||
          !!(
            node.exportClause &&
            ts.isNamedExports(node.exportClause) &&
            node.exportClause.elements.length &&
            node.exportClause.elements.every((e) => e.isTypeOnly)
          );
        add(node, literal(node.moduleSpecifier), typeOnly, 'export');
      } else if (
        ts.isImportEqualsDeclaration(node) &&
        ts.isExternalModuleReference(node.moduleReference)
      ) {
        add(
          node,
          literal(node.moduleReference.expression),
          node.isTypeOnly,
          'require',
        );
      } else if (
        ts.isImportTypeNode(node) &&
        ts.isLiteralTypeNode(node.argument)
      ) {
        add(node, literal(node.argument.literal), true, 'import-type');
      } else if (
        ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          node.expression.getText(file) === 'require')
      ) {
        add(
          node,
          literal(node.arguments[0]),
          false,
          node.expression.kind === ts.SyntaxKind.ImportKeyword
            ? 'dynamic-import'
            : 'require',
        );
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  return { edges, unresolved, dynamicSites };
}

export function runtimeCycles(paths, edges) {
  const graph = new Map(paths.map((path) => [path, []]));
  for (const edge of edges)
    if (!edge.typeOnly && graph.has(edge.from) && graph.has(edge.to))
      graph.get(edge.from).push(edge.to);
  let next = 0;
  const indices = new Map(),
    low = new Map(),
    stack = [],
    onStack = new Set(),
    cycles = [];
  function connect(node) {
    indices.set(node, next);
    low.set(node, next++);
    stack.push(node);
    onStack.add(node);
    for (const target of graph.get(node)) {
      if (!indices.has(target)) {
        connect(target);
        low.set(node, Math.min(low.get(node), low.get(target)));
      } else if (onStack.has(target))
        low.set(node, Math.min(low.get(node), indices.get(target)));
    }
    if (low.get(node) === indices.get(node)) {
      const members = [];
      let member;
      do {
        member = stack.pop();
        onStack.delete(member);
        members.push(member);
      } while (member !== node);
      if (members.length > 1 || graph.get(node).includes(node))
        cycles.push({
          members: members.sort((a, b) => a.localeCompare(b)),
          edges: edges.filter(
            (e) =>
              !e.typeOnly && members.includes(e.from) && members.includes(e.to),
          ),
        });
    }
  }
  for (const path of paths) if (!indices.has(path)) connect(path);
  return cycles;
}
