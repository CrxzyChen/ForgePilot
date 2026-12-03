import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

const baseline = resolve('artifacts/r9-rollback-gg408h1d/restore-verification');
const move = JSON.parse(
  readFileSync('artifacts/r9-command-dto-move.json', 'utf8'),
);
const printer = ts.createPrinter({ removeComments: true });
const parse = (path, source) =>
  ts.createSourceFile(
    path,
    source,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
const emitted = (path, source) => {
  const result = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      jsx: ts.JsxEmit.ReactJSX,
      removeComments: true,
    },
  });
  const normalized = ts.transform(parse(path, result.outputText), [
    (context) => {
      const visit = (node) =>
        ts.isNamedImports(node)
          ? ts.factory.updateNamedImports(
              node,
              ts.factory.createNodeArray([...node.elements], false),
            )
          : ts.visitEachChild(node, visit, context);
      return (tree) => ts.visitNode(tree, visit);
    },
  ]);
  const printed = printer.printFile(normalized.transformed[0]);
  normalized.dispose();
  return printed;
};
const sources = {};
for (const file of move.changed) {
  const current = readFileSync(file, 'utf8');
  assert.equal(
    emitted(file, current),
    emitted(file, readFileSync(join(baseline, file), 'utf8')),
    `Type-only move changed emitted behavior: ${file}`,
  );
  sources[file.replaceAll('\\', '/')] = createHash('sha256')
    .update(current)
    .digest('hex');
}
let declarations = 0;
for (const [origin, target, names] of move.specs) {
  const tree = parse(origin, readFileSync(origin, 'utf8'));
  const original = parse(origin, readFileSync(join(baseline, origin), 'utf8'));
  const targetPath = `studio/contracts/commands/${target}`;
  const contract = parse(targetPath, readFileSync(targetPath, 'utf8'));
  for (const name of names) {
    assert(
      !tree.statements.some((node) => node.name?.text === name),
      `Duplicate old declaration: ${name}`,
    );
    const before = original.statements.find((node) => node.name?.text === name);
    const after = contract.statements.find((node) => node.name?.text === name);
    assert(after, name);
    assert.equal(
      printer.printNode(ts.EmitHint.Unspecified, after, contract),
      printer.printNode(ts.EmitHint.Unspecified, before, original),
      `DTO shape changed: ${name}`,
    );
    declarations++;
  }
  assert(
    contract.statements.every(
      (node) =>
        ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node),
    ),
    'Contracts must contain only data declarations',
  );
  sources[targetPath] = createHash('sha256')
    .update(readFileSync(targetPath))
    .digest('hex');
}
const inputs = JSON.parse(
  readFileSync('artifacts/r9-command-input-move.json', 'utf8'),
);
for (const { file, targetPath, method, name } of inputs) {
  const original = parse(file, readFileSync(join(baseline, file), 'utf8'));
  let declaration;
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && node.name.getText(original) === method)
      declaration = node;
    ts.forEachChild(node, visit);
  };
  visit(original);
  const contract = parse(targetPath, readFileSync(targetPath, 'utf8'));
  const moved = contract.statements.find((node) => node.name?.text === name);
  assert.equal(
    printer.printNode(ts.EmitHint.Unspecified, moved.type, contract),
    printer.printNode(
      ts.EmitHint.Unspecified,
      declaration.parameters[0].type,
      original,
    ),
    name,
  );
}
const output = mkdtempSync(resolve('artifacts/r9-command-dtos-'));
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      acceptanceId: 'P55-01',
      partial: true,
      declarations,
      inputs: inputs.length,
      consumers: move.changed.length,
      unchangedRuntimeEmission: true,
      baseline,
      sources,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    {
      output,
      declarations,
      consumers: move.changed.length,
      passed: true,
      partial: true,
    },
    null,
    2,
  ),
);
