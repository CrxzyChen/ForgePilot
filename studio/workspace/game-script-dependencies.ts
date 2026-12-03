import { posix } from 'node:path';
import type ts from 'typescript';
import { getInstalledTypeScript } from '../compiler/installed-typescript.ts';
import { ProjectError } from '../contracts/project.ts';

/** Resolve emitted CommonJS dependencies using the same registered-source rules as the sandbox. */
export function gameScriptDependencies(
  code: string,
  source: string,
  registered: ReadonlySet<string>,
): string[] {
  const installedTs = getInstalledTypeScript();
  const dependencies = new Set<string>();
  const file = installedTs.createSourceFile(
    source,
    code,
    installedTs.ScriptTarget.ESNext,
    true,
    installedTs.ScriptKind.JS,
  );
  const visit = (node: ts.Node) => {
    if (
      installedTs.isCallExpression(node) &&
      installedTs.isIdentifier(node.expression) &&
      node.expression.text === 'require'
    ) {
      const argument = node.arguments[0];
      if (
        node.arguments.length !== 1 ||
        !argument ||
        !installedTs.isStringLiteralLike(argument)
      )
        throw new ProjectError(
          'BUILD_DYNAMIC_SCRIPT_IMPORT',
          `打包需要静态模块引用：${source}`,
        );
      const specifier = argument.text;
      if (specifier !== '@aigame/sdk') {
        if (!specifier.startsWith('./') && !specifier.startsWith('../'))
          throw new ProjectError(
            'BUILD_SCRIPT_IMPORT_UNSUPPORTED',
            `不支持外部模块：${source} → ${specifier}`,
          );
        const base = posix.normalize(
          posix.join(posix.dirname(source), specifier),
        );
        const resolved = [base, `${base}.ts`, `${base}/index.ts`].find((path) =>
          registered.has(path),
        );
        if (!resolved || base.startsWith('../') || posix.isAbsolute(base))
          throw new ProjectError(
            'BUILD_SCRIPT_IMPORT_MISSING',
            `相对模块未登记：${source} → ${specifier}`,
          );
        dependencies.add(resolved);
      }
    }
    installedTs.forEachChild(node, visit);
  };
  visit(file);
  return [...dependencies];
}
