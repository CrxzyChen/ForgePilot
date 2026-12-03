import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import ts from 'typescript';
import { preservedTypedContractSource } from './contract-evolution.ts';

export function validateContractSource(
  path: string,
  content = readFileSync(path, 'utf8'),
) {
  const tree = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const allowed = [resolve('studio/contracts') + sep, resolve('schemas') + sep];
  let checked = 0;
  function check(specifier: string) {
    assert(
      specifier.startsWith('.'),
      `External contract implementation dependency: ${specifier}`,
    );
    const target = resolve(dirname(path), specifier);
    assert(
      allowed.some((root) => target.startsWith(root)),
      `Editor dependency in contract: ${path} -> ${specifier}`,
    );
    checked++;
  }
  function visit(node: ts.Node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      check(node.moduleSpecifier.text);
    if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      check(node.argument.literal.text);
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText(tree) === 'require') &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    )
      check(node.arguments[0].text);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return checked;
}
export function declarationTexts(path: string, names?: string[]) {
  const tree = ts.createSourceFile(
    path,
    preservedTypedContractSource(path).content,
    ts.ScriptTarget.Latest,
    true,
  );
  function semantic(node: ts.Node): unknown {
    if (ts.isImportTypeNode(node) && node.qualifier)
      return [
        'type-reference',
        node.qualifier.getText(tree),
        ...(node.typeArguments ?? []).map(semantic),
      ];
    if (ts.isTypeReferenceNode(node))
      return [
        'type-reference',
        node.typeName.getText(tree),
        ...(node.typeArguments ?? []).map(semantic),
      ];
    const children: unknown[] = [];
    ts.forEachChild(node, (child) => {
      children.push(semantic(child));
    });
    const text = (node as ts.Node & { text?: string }).text;
    return [
      node.kind,
      typeof text === 'string' ? text : null,
      ts.isVariableDeclarationList(node)
        ? node.flags & ts.NodeFlags.BlockScoped
        : null,
      ...children,
    ];
  }
  const texts = tree.statements
    .filter((statement) => !ts.isImportDeclaration(statement))
    .filter(
      (statement) =>
        !names ||
        names.some((name) =>
          new RegExp(`\\b(?:type|interface|const)\\s+${name}\\b`, 'u').test(
            statement.getText(tree),
          ),
        ),
    )
    .map((statement) => JSON.stringify(semantic(statement)));
  return names ? texts.sort() : texts;
}
