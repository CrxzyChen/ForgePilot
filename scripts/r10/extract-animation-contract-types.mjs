// Structural extraction only: existing type definitions and direct import rewiring.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import ts from 'typescript';
import { walk } from './architecture-inventory.ts';

const workspace = resolve('.');
const destination = resolve('studio/contracts/animation-bindings.ts');
assert(
  !process.argv.includes('--apply') || !readFileIfPresent(destination),
  'Destination already exists',
);
function readFileIfPresent(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
const modules = new Map();
function load(path) {
  path = resolve(path);
  if (modules.has(path)) return modules.get(path);
  assert(path.startsWith(workspace + sep), 'Type extraction escapes workspace');
  const text = readFileSync(path, 'utf8');
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const declarations = new Map(),
    imports = new Map();
  for (const node of tree.statements) {
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node))
      declarations.set(node.name.text, node);
    if (
      ts.isImportDeclaration(node) &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    )
      for (const item of node.importClause.namedBindings.elements)
        imports.set(item.name.text, {
          path: resolve(dirname(path), node.moduleSpecifier.text),
          name: (item.propertyName ?? item.name).text,
        });
  }
  const sourceModule = { path, text, tree, declarations, imports };
  modules.set(path, sourceModule);
  return sourceModule;
}
const selected = new Map(),
  exportedNames = new Map();
const globals = new Set([
  'Record',
  'Omit',
  'Pick',
  'Partial',
  'Readonly',
  'Array',
  'ReadonlyArray',
  'Map',
  'ReadonlyMap',
  'Set',
  'ReadonlySet',
]);
function select(path, name) {
  const sourceModule = load(path),
    id = `${sourceModule.path}::${name}`;
  if (selected.has(id)) return;
  const node = sourceModule.declarations.get(name);
  assert(node, `Missing type declaration: ${id}`);
  assert(
    !exportedNames.has(name) || exportedNames.get(name) === id,
    `Ambiguous moved type: ${name}`,
  );
  selected.set(id, { sourceModule, node, name });
  exportedNames.set(name, id);
  function visit(child) {
    if (
      ts.isImportTypeNode(child) &&
      ts.isLiteralTypeNode(child.argument) &&
      ts.isStringLiteral(child.argument.literal)
    ) {
      assert(
        child.qualifier && ts.isIdentifier(child.qualifier),
        'Unsupported qualified type query',
      );
      select(
        resolve(dirname(sourceModule.path), child.argument.literal.text),
        child.qualifier.text,
      );
    } else if (
      ts.isTypeReferenceNode(child) &&
      ts.isIdentifier(child.typeName)
    ) {
      const dependency = child.typeName.text;
      if (!globals.has(dependency)) {
        if (sourceModule.declarations.has(dependency))
          select(sourceModule.path, dependency);
        else {
          const imported = sourceModule.imports.get(dependency);
          assert(
            imported && imported.name === dependency,
            `Unresolved/aliased type: ${id} -> ${dependency}`,
          );
          select(imported.path, imported.name);
        }
      }
    } else if (ts.isTypeQueryNode(child))
      throw Error(`Value-dependent type requires review: ${id}`);
    ts.forEachChild(child, visit);
  }
  ts.forEachChild(node, visit);
}
const protocolPath = resolve('studio/contracts/runtime-session-protocol.ts');
const protocol = readFileSync(protocolPath, 'utf8');
for (const match of protocol.matchAll(/import\('([^']+)'\)\.(\w+)/gu))
  select(resolve(dirname(protocolPath), match[1]), match[2]);
const entries = [...selected.values()];
console.log(
  JSON.stringify(
    {
      selectedTypes: entries.map(({ sourceModule, name }) => ({
        source: relative(workspace, sourceModule.path).replaceAll('\\', '/'),
        name,
      })),
      algorithmChanges: 0,
    },
    null,
    2,
  ),
);
if (!process.argv.includes('--apply')) process.exit(0);
writeFileSync(
  destination,
  entries
    .map(({ sourceModule, node }) =>
      node
        .getText(sourceModule.tree)
        .replace(/import\('[^']+'\)\.(\w+)/gu, '$1'),
    )
    .join('\n\n') + '\n',
);
const movedByPath = new Map();
for (const entry of entries) {
  const list = movedByPath.get(entry.sourceModule.path) ?? [];
  list.push(entry);
  movedByPath.set(entry.sourceModule.path, list);
}
for (const [path, moved] of movedByPath) {
  let text = readFileSync(path, 'utf8');
  for (const { node } of [...moved].sort(
    (a, b) => b.node.getFullStart() - a.node.getFullStart(),
  ))
    text = text.slice(0, node.getFullStart()) + text.slice(node.getEnd());
  const route = relative(dirname(path), destination).replaceAll('\\', '/');
  text =
    `import type { ${moved.map(({ name }) => name).join(', ')} } from '${route.startsWith('.') ? route : './' + route}';\n` +
    text;
  writeFileSync(path, text);
}
for (const path of [
  'studio',
  'scripts',
  'sdk',
  'app',
  'components',
  'lib',
].flatMap((root) => walk(root))) {
  if (!/\.(?:ts|tsx|js|mjs|cjs)$/u.test(path)) continue;
  let text = readFileSync(path, 'utf8');
  const before = text;
  text = text.replace(
    /import\s+(type\s+)?\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?/gu,
    (whole, typeOnly = '', names, source) => {
      if (!source.startsWith('.')) return whole;
      const moved = movedByPath.get(resolve(dirname(path), source));
      if (!moved) return whole;
      const selectedNames = new Set(moved.map(({ name }) => name));
      const tokens = names
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean);
      const redirected = tokens.filter((name) =>
        selectedNames.has(name.replace(/^type\s+/u, '').split(' as ')[0]),
      );
      if (!redirected.length) return whole;
      const retained = tokens.filter((name) => !redirected.includes(name));
      const route = relative(dirname(resolve(path)), destination).replaceAll(
        '\\',
        '/',
      );
      return (
        (retained.length
          ? `import ${typeOnly}{ ${retained.join(', ')} } from '${source}';\n`
          : '') +
        `import ${typeOnly}{ ${redirected.join(', ')} } from '${route.startsWith('.') ? route : './' + route}';`
      );
    },
  );
  text = text.replace(/import\('([^']+)'\)\.(\w+)/gu, (whole, source, name) => {
    const moved = movedByPath.get(resolve(dirname(path), source));
    if (!moved?.some((entry) => entry.name === name)) return whole;
    const route = relative(dirname(resolve(path)), destination).replaceAll(
      '\\',
      '/',
    );
    return `import('${route.startsWith('.') ? route : './' + route}').${name}`;
  });
  if (text !== before) writeFileSync(path, text);
}
for (const [path] of movedByPath) {
  const tree = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  if (
    tree.statements.every(
      (node) =>
        ts.isImportDeclaration(node) &&
        /^import\s+type\b/u.test(node.getText(tree)),
    )
  ) {
    assert(
      path.startsWith(workspace + sep) && path !== destination,
      'Unsafe empty-sourceModule removal',
    );
    unlinkSync(path);
  }
}
writeFileSync(
  'artifacts/r10-architecture/animation-type-relocation.json',
  JSON.stringify(
    entries.map(({ sourceModule, name }) => ({
      origin: relative(workspace, sourceModule.path).replaceAll('\\', '/'),
      current: 'studio/contracts/animation-bindings.ts',
      name,
    })),
    null,
    2,
  ) + '\n',
);
