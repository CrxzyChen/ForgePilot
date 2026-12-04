import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export type OwnershipRule = {
  prefix: string;
  domain: string;
  disposition: 'retain' | 'relocate' | 'split';
  targets: string[];
  rationale: string;
};
export type InventoryPolicy = {
  version: string;
  identity: string;
  sourceRoots: string[];
  optionalSourceRoots?: string[];
  rootFiles: string[];
  excludedPrefixes: Array<{ prefix: string; reason: string }>;
  excludedDirectoryNames: string[];
  rules: OwnershipRule[];
};
export type OwnedFile = {
  path: string;
  sha256: string;
  domain: string;
  rule: string;
  disposition: OwnershipRule['disposition'];
  targets: string[];
};
export function digest(bytes: string | Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}
export function readJson(path: string) {
  return JSON.parse(readFileSync(path, 'utf8'));
}
export function walk(
  path: string,
  excludedDirectoryNames: string[] = [],
): string[] {
  if (!existsSync(path)) return [];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const child = join(path, entry.name).replaceAll('\\', '/');
    assert(
      !entry.isSymbolicLink(),
      `Source symlink requires explicit review: ${child}`,
    );
    if (entry.isDirectory() && excludedDirectoryNames.includes(entry.name))
      return [];
    return entry.isDirectory() ? walk(child, excludedDirectoryNames) : [child];
  });
}
export function collectSourceFiles(policy: InventoryPolicy) {
  for (const path of [...policy.sourceRoots, ...policy.rootFiles])
    assert(existsSync(path), `Missing source scope: ${path}`);
  const optionalRoots = (policy.optionalSourceRoots ?? []).filter(root => existsSync(root));
  return [
    ...new Set([
      ...policy.rootFiles,
      ...[...policy.sourceRoots, ...optionalRoots].flatMap((root) =>
        walk(root, policy.excludedDirectoryNames),
      ),
    ]),
  ]
    .filter(
      (path) =>
        !policy.excludedPrefixes.some((entry) => path.startsWith(entry.prefix)),
    )
    .sort();
}
export function assignOwnership(
  paths: string[],
  policy: InventoryPolicy,
): OwnedFile[] {
  assert.equal(
    new Set(policy.rules.map((rule) => rule.prefix)).size,
    policy.rules.length,
    'Duplicate ownership rule',
  );
  return paths.map((path) => {
    const candidates = policy.rules
      .filter((rule) => path.startsWith(rule.prefix))
      .sort((a, b) => b.prefix.length - a.prefix.length);
    const selected = candidates[0];
    assert(selected, `Unowned production file: ${path}`);
    assert(
      !candidates[1] || candidates[1].prefix.length < selected.prefix.length,
      `Ambiguous ownership: ${path}`,
    );
    assert(
      selected.rationale && selected.targets.length > 0,
      `Unspecified ownership: ${path}`,
    );
    return {
      path,
      sha256: digest(readFileSync(path)),
      domain: selected.domain,
      rule: selected.prefix,
      disposition: selected.disposition,
      targets: selected.targets,
    };
  });
}
export function validateOwnership(paths: string[], entries: OwnedFile[]) {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    assert(
      entry.domain && /^[a-f0-9]{64}$/u.test(entry.sha256),
      `Invalid record: ${entry.path}`,
    );
    counts.set(entry.path, (counts.get(entry.path) ?? 0) + 1);
  }
  assert.equal(entries.length, paths.length, 'Ownership file count mismatch');
  for (const path of paths)
    assert.equal(counts.get(path), 1, `Missing/duplicate ownership: ${path}`);
  assert.equal(counts.size, paths.length, 'Unexpected ownership path');
}
export function testIdentities(paths: string[]) {
  const identities: Array<{
    id: string;
    path: string;
    kind: string;
    name: string;
    declaredIgnored: boolean;
    execution: 'NOT_RUN';
  }> = [];
  for (const path of paths) {
    const text = readFileSync(path, 'utf8');
    if (path.endsWith('.rs')) {
      const occurrences = new Map<string, number>();
      for (const match of text.matchAll(
        /#\[test\]\s*((?:#\[[^\]]*\]\s*)*)(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z_0-9]*)/gu,
      )) {
        const name = match[2]!;
        const occurrence = (occurrences.get(name) ?? 0) + 1;
        occurrences.set(name, occurrence);
        const priorAttributes =
          text
            .slice(Math.max(0, match.index! - 150), match.index!)
            .match(/((?:#\[[^\]]*\]\s*)+)$/u)?.[1] ?? '';
        identities.push({
          id: `${path}::${name}::${occurrence}`,
          path,
          name,
          kind: 'rust-test-declaration',
          declaredIgnored: /#\[ignore(?:\s*=.*?)?\]/u.test(
            priorAttributes + match[1],
          ),
          execution: 'NOT_RUN',
        });
      }
    } else if (
      /\.(?:ts|tsx|js|mjs|cjs)$/u.test(path) &&
      (path.startsWith('scripts/check-') ||
        path.startsWith('tests/') ||
        /(?:test|spec)\./u.test(path))
    ) {
      const tree = ts.createSourceFile(
        path,
        text,
        ts.ScriptTarget.Latest,
        true,
      );
      const occurrences = new Map<string, number>();
      function visit(node: ts.Node) {
        if (
          ts.isCallExpression(node) &&
          /^(?:assert(?:\.[\w]+)?|(?:test|it|describe)(?:\.(?:skip|only))?)$/u.test(
            node.expression.getText(tree),
          )
        ) {
          const source = node.getText(tree).replace(/\s+/gu, ' ');
          const hash = digest(source);
          const occurrence = (occurrences.get(hash) ?? 0) + 1;
          occurrences.set(hash, occurrence);
          identities.push({
            id: `${path}::${hash}::${occurrence}`,
            path,
            kind: 'typescript-source-assertion-anchor',
            name: source.slice(0, 160),
            declaredIgnored: node.expression.getText(tree).endsWith('.skip'),
            execution: 'NOT_RUN',
          });
        }
        ts.forEachChild(node, visit);
      }
      visit(tree);
    }
  }
  assert.equal(
    new Set(identities.map((entry) => entry.id)).size,
    identities.length,
    'Duplicate test identity',
  );
  return identities;
}
