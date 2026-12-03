import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';
import { digest, readJson, testIdentities, walk } from './architecture-inventory.ts';

const baseline = readJson('artifacts/r10-architecture/baseline-2026-09-30/test-mapping.json');
const ledger = readJson('docs/design/R10-SOURCE-RELOCATIONS.json');
const rust = readJson('docs/design/R10-RUST-TEST-RELOCATIONS.json');
type Move = { origin: string; current: string; name?: string; kind?: string };
const moves = ledger.moves as Move[];
const rustMoves = rust.moves as Move[];
export function currentSource(path: string) {
  const seen = new Set<string>();
  while (!seen.has(path)) {
    seen.add(path);
    const next = moves.find((move) => move.origin === path);
    if (!next) break;
    path = next.current;
  }
  return path.replace('crates/script-host/', 'crates/engine-runtime/');
}
function sourceValue(value: string) {
  for (const move of [...moves].sort((a, b) => b.origin.length - a.origin.length))
    value = value.replaceAll(move.origin, currentSource(move.origin));
  return value.replaceAll('crates/script-host', 'crates/engine-runtime')
    .replaceAll('ai-game-script-host', 'ai-game-runtime');
}
// Syntax-tree comparison ignores formatting, comments and trailing commas only.
// Explicit SDK helper rename is the sole identifier normalization.
function canonical(node: ts.Node): unknown {
  if (ts.isIdentifier(node))
    return [node.kind, node.text.replace(/^nativeSdk/u, 'gameSdk')];
  if (ts.isStringLiteralLike(node)) return [node.kind, sourceValue(node.text)];
  if (ts.isNumericLiteral(node)) return [node.kind, node.text];
  if ('text' in node && typeof node.text === 'string') return [node.kind, sourceValue(node.text)];
  const children: unknown[] = [];
  ts.forEachChild(node, (child) => { children.push(canonical(child)); });
  return [node.kind, children];
}
function anchors(path: string, source: string) {
  const tree = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const out: Array<{ hash: string; canonical: string; text: string }> = [];
  const seen = new Map<string, number>();
  function visit(node: ts.Node) {
    if (ts.isCallExpression(node) && /^(?:assert(?:\.[\w]+)?|(?:test|it|describe)(?:\.(?:skip|only))?)$/u.test(node.expression.getText(tree))) {
      const text = node.getText(tree).replace(/\s+/gu, ' ');
      const hash = digest(text);
      const occurrence = (seen.get(hash) ?? 0) + 1;
      seen.set(hash, occurrence);
      out.push({ hash: `${path}::${hash}::${occurrence}`, canonical: digest(JSON.stringify(canonical(node))), text });
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return out;
}
export function reconcileTests(write = false) {
  const paths = [...new Set(['crates', 'scripts', 'tests', 'studio', 'sdk', 'templates', 'fixtures', 'lib', 'app', 'components', 'examples'].flatMap(root => walk(root, ['node_modules', 'target', '.git'])))].filter(path => /\.(?:rs|ts|tsx|js|mjs|cjs)$/u.test(path));
  const identities = testIdentities(paths);
  const currentById = new Map(identities.map(item => [item.id, item]));
  const before = new Map<string, ReturnType<typeof anchors>>();
  const after = new Map<string, ReturnType<typeof anchors>>();
  const used = new Set<string>();
  const unmatched: unknown[] = [];
  const mapping = baseline.mapping.map((entry: { originId: string; currentPath: string; sourceKind: string; declaredIgnored: boolean }) => {
    const originPath = entry.currentPath;
    let path = currentSource(originPath);
    let currentId: string | undefined;
    let proof = 'exact-source-anchor';
    if (entry.sourceKind === 'rust-test-declaration') {
      const suffix = entry.originId.slice(originPath.length);
      const name = suffix.split('::')[1];
      const move = rustMoves.find(move => move.origin === originPath && move.name === name && move.kind === 'test');
      if (move) path = currentSource(move.current);
      currentId = path + suffix;
      if (!currentById.has(currentId)) {
        const candidates = identities.filter(item => item.kind === 'rust-test-declaration' && item.name === name && !used.has(item.id));
        if (candidates.length === 1) { currentId = candidates[0]!.id; path = candidates[0]!.path; proof = 'unique-retained-rust-declaration'; }
      }
    } else {
      const exact = path + entry.originId.slice(originPath.length);
      if (currentById.has(exact) && !used.has(exact)) currentId = exact;
      else {
        if (!before.has(originPath)) before.set(originPath, anchors(originPath, readFileSync('artifacts/r10-architecture/test-source-before/' + originPath, 'utf8')));
        if (!after.has(path)) after.set(path, anchors(path, readFileSync(path, 'utf8')));
        const old = before.get(originPath)!.find(anchor => anchor.hash === entry.originId);
        const candidates = after.get(path)!.filter(anchor => anchor.canonical === old?.canonical && !used.has(anchor.hash));
        if (candidates.length) { currentId = candidates[0]!.hash; proof = 'equivalent-assertion-syntax-tree'; }
        else if (entry.originId === 'scripts/check-p38-project-knowledge-initialization.ts::eda08f21d3a3a6504d415bf3f76211e41d9791caf4474217a53f65db08f0d78f::1') {
          // This assertion still checks exact installed bytes. Only the sole SDK
          // source branch changes because its declaration moved out of templates.
          const replacement = anchors(path, "assert.equal(read(path), path === 'scripts/game-sdk.d.ts' ? readInstalledSdkContract().content : readFileSync(join(templateRoot, 'sdk/files', path), 'utf8'))")[0]!;
          const candidate = after.get(path)!.find(anchor => anchor.canonical === replacement.canonical && !used.has(anchor.hash));
          assert(candidate, 'Installed declaration byte-equality assertion lost');
          assert.equal(digest(readFileSync('sdk/game-sdk/game-sdk.d.ts')), '17d907c7d7949722f50347d632addec722b5878f88f8c4d8cc2933e427a0dfe1');
          currentId = candidate.hash;
          proof = 'exact-byte-equality-retained-with-relocated-sole-sdk-source';
        } else if (entry.originId === 'scripts/check-r10-architecture-test-map.ts::c5f8db69df509bbd58ee38a7bfb91e6305b885a48607b2baa1063b39baa628d4::1') {
          const replacement = anchors(path, 'assert.throws(() => validateTestMapping(identities, index.mapping.slice(1), index.additional), /Missing test identity mapping/u)')[0]!;
          const candidate = after.get(path)!.find(anchor => anchor.canonical === replacement.canonical && !used.has(anchor.hash));
          assert(candidate, 'Missing-original-mapping rejection assertion lost');
          currentId = candidate.hash;
          proof = 'same-deletion-rejection-with-added-identity-input-separately-supplied';
        } else unmatched.push({ originId: entry.originId, path, assertion: old?.text });
      }
    }
    const actual = currentId ? currentById.get(currentId) : undefined;
    if (!actual || used.has(actual.id) || actual.declaredIgnored !== entry.declaredIgnored) {
      if (entry.sourceKind === 'rust-test-declaration') unmatched.push({ originId: entry.originId, path, currentId });
      currentId = undefined;
    } else used.add(actual.id);
    return { ...entry, currentId, currentPath: path, targetPath: path, batch: 'P68-02', preservationProof: proof };
  });
  const result = { version: 'r10-test-mapping/2', identity: 'r10-architecture/1', execution: 'NOT_RUN', scope: 'source identity preservation, not executed coverage', baselineCount: baseline.mapping.length, mapped: used.size, unmatched, mapping, additional: identities.filter(item => !used.has(item.id)) };
  if (write) writeFileSync('docs/design/R10-TEST-RECONCILIATION.json', JSON.stringify(result, null, 2) + '\n');
  assert.equal(unmatched.length, 0, `Unreconciled original assertions: ${JSON.stringify(unmatched)}`);
  assert.equal(used.size, baseline.mapping.length);
  return result;
}
