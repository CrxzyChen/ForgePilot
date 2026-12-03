import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { GAME_SDK } from '../../studio/compiler/game-sdk-contract.ts';

// A source-currency diagnostic only. No old evidence hash or SDK admission is waived.
const original =
  'artifacts/engine-functional/r11-contract-7TwUO6/installed-contract/game-sdk.d.ts';
const current = 'sdk/game-sdk/game-sdk.d.ts';
const contract = 'docs/design/R11-RUNTIME-CONTRACT.json';
const originalHash =
  '17d907c7d7949722f50347d632addec722b5878f88f8c4d8cc2933e427a0dfe1';
const currentHash =
  'd63bfd63dab62207d9c39ceedcc98c047ba3b24d23dfe11a462876e9de3d3c9a';
const before =
  '    /** Explicit native-scene-audio/1. Committed fixed-Tick voice state;';
const after =
  '    /** Explicit native-scene-audio/1 (project6–9) or /2 (project10).\n     * Committed fixed-Tick voice state;';
const hashes: Record<string, string> = {};
function sha(value: Buffer | string) {
  return createHash('sha256').update(value).digest('hex');
}
function read(path: string) {
  const bytes = readFileSync(path);
  hashes[path] = sha(bytes);
  return bytes.toString('utf8');
}
const baseline = read(original),
  declaration = read(current);
const frozen = JSON.parse(read(contract));
read('scripts/engine/check-sdk-declaration-comment-currency.ts');
read('studio/compiler/game-sdk-contract.ts');
read('node_modules/typescript/package.json');
read('node_modules/typescript/lib/typescript.js');
function tokens(source: string) {
  // Parsed children correctly resume template-literal tokens after `${...}`.
  // A standalone scanner needs parser-driven rescanTemplateToken calls.
  const file = ts.createSourceFile(
    'game-sdk.d.ts',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const result: Array<[number, string]> = [];
  function visit(node: ts.Node) {
    if (
      node.kind === ts.SyntaxKind.EndOfFileToken ||
      (node.kind >= ts.SyntaxKind.FirstJSDocNode &&
        node.kind <= ts.SyntaxKind.LastJSDocNode)
    )
      return;
    const children = node.getChildren(file);
    if (children.length) children.forEach(visit);
    else result.push([node.kind, node.getText(file)]);
  }
  visit(file);
  return result;
}
function admit(old: string, live: string, expected: string) {
  assert.equal(
    sha(old),
    originalHash,
    'Preserved declaration does not match the frozen SDK',
  );
  assert.equal(expected, originalHash, 'Unknown frozen declaration');
  assert.equal(sha(live), currentHash, 'Unknown current declaration');
  assert.equal(
    old.split(before).length,
    2,
    'Comment projection must occur exactly once',
  );
  assert.equal(
    old.replace(before, after),
    live,
    'Unexpected source change outside the exact comment',
  );
  assert.deepEqual(
    tokens(old),
    tokens(live),
    'TypeScript non-trivia tokens differ',
  );
  const printer = ts.createPrinter({ removeComments: true });
  const parse = (text: string) =>
    ts.createSourceFile(
      'game-sdk.d.ts',
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
  assert.equal(
    printer.printFile(parse(old)),
    printer.printFile(parse(live)),
    'Declaration AST print differs',
  );
}
const root = resolve(
  'artifacts/engine-functional/sdk-declaration-comment-currency',
);
mkdirSync(root, { recursive: true });
const output = mkdtempSync(resolve(root, 'audit-'));
const cases: Array<{
  id: string;
  status: string;
  details?: unknown;
  error?: string;
}> = [];
function test(id: string, run: () => unknown) {
  try {
    cases.push({ id, status: 'PASS', details: run() });
  } catch (error) {
    cases.push({ id, status: 'FAIL', error: String(error) });
  }
}
test('frozen-and-current-sdk-identity-exact-comment-projection', () => {
  assert.equal(frozen.sdk.declaration, current);
  assert.equal(frozen.sdk.declarationSha256, originalHash);
  for (const key of ['name', 'version', 'backend', 'import'] as const)
    assert.equal(frozen.sdk[key], GAME_SDK[key]);
  admit(baseline, declaration, frozen.sdk.declarationSha256);
  return {
    originalHash,
    currentHash,
    tokenCount: tokens(declaration).length,
    commentOnly: true,
  };
});
test('source-currency-rejects-type-api-and-unknown-comment-deltas', () => {
  const controls: Array<[string, string, string, string]> = [
    [
      'changed-return-type',
      baseline,
      declaration.replace('voice: SemanticId;', 'voice: number;'),
      originalHash,
    ],
    [
      'added-public-api',
      baseline,
      declaration + '\ndeclare const unauthorizedApi: number;\n',
      originalHash,
    ],
    [
      'changed-template-literal',
      baseline,
      declaration.replace('`${string}:${string}`', '`${number}:${string}`'),
      originalHash,
    ],
    [
      'unknown-comment-edit',
      baseline,
      declaration.replace('Committed fixed-Tick', 'Committed variable-Tick'),
      originalHash,
    ],
    ['mutated-preserved-source', baseline + '\n', declaration, originalHash],
    ['wrong-frozen-hash', baseline, declaration, currentHash],
  ];
  for (const [name, old, live, hash] of controls)
    assert.throws(() => admit(old, live, hash), name);
  // The lexical comparison itself detects API changes even without hash filtering.
  assert.notDeepEqual(tokens(declaration), tokens(controls[0]![2]));
  assert.notDeepEqual(tokens(declaration), tokens(controls[1]![2]));
  assert.notDeepEqual(tokens(declaration), tokens(controls[2]![2]));
  return {
    rejected: controls.length,
    controls: controls.map(([id]) => id),
    originalsUnmodified: true,
  };
});
const changedInputs = Object.entries(hashes)
  .filter(([path, hash]) => sha(readFileSync(path)) !== hash)
  .map(([path]) => path);
const failures = cases.filter((c) => c.status !== 'PASS');
const report = {
  identity: 'sdk-declaration-comment-currency/1',
  status: failures.length || changedInputs.length ? 'FAIL' : 'PASS',
  qualification: 'NOT_RUN',
  formalEvidencePromotion: false,
  globalPlanningAdmission: false,
  typescriptVersion: ts.version,
  scope:
    'Only the exact root declaration comment delta. No runtime, guest, compiler manifest admission, installed project, backend delivery or historical whole-receipt currency inferred.',
  original,
  current,
  contract,
  cases,
  failures,
  skips: [],
  changedInputs,
  hashes,
  artifactHashes: {},
  historicalPlanningFailure:
    'artifacts/engine-functional-planning/run-fI35UA/result.json',
  historicalFailureUnchanged: true,
};
const receipt = resolve(output, 'result.json');
writeFileSync(receipt, JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    status: report.status,
    receipt,
    cases: cases.map(({ id, status }) => ({ id, status })),
  }),
);
if (report.status !== 'PASS') process.exitCode = 1;
