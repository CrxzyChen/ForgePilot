import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { hashFile, readJson } from './evidence.ts';

export const r10AuthoringSnapshot =
  'docs/history/fixtures/r10-native-scene-resource-parity-v1.ts.txt';

/** Compare each runnable case to the exact source recorded by the failed P77 run. */
export function r13AuthoringAssertionMapping() {
  const original = 'scripts/check-r10-native-scene-resource-parity.ts';
  const current = 'scripts/engine/check-r13-authoring-parity.ts';
  const historicalFailure =
    'artifacts/engine-functional/R13/P77-01/run-L7dh9L/result.json';
  const frozen = readJson<{ hashes: Record<string, string> }>(
    historicalFailure,
  );
  assert.equal(hashFile(r10AuthoringSnapshot), frozen.hashes[original]);
  const printer = ts.createPrinter({ removeComments: true });
  function calls(path: string) {
    const source = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const result: string[] = [];
    function visit(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        /^assert(?:\.|$)/u.test(node.expression.getText(source))
      )
        result.push(printer.printNode(ts.EmitHint.Expression, node, source));
      ts.forEachChild(node, visit);
    }
    visit(source);
    return result;
  }
  const old = calls(r10AuthoringSnapshot);
  const admission = new Map([
    [
      "assert.equal(json('scripts/runtime.json').version, 'game-project/3')",
      "assert.equal(json('scripts/runtime.json').version, 'game-project/6')",
    ],
    [
      "assert(!existsSync(join(root, 'scripts/runtime.json')))",
      "assert(existsSync(join(root, 'scripts/runtime.json')))",
    ],
  ]);
  assert.equal(old.length, 56);
  assert([...admission.keys()].every((call) => old.includes(call)));
  function verifyMapping(path: string, mapped: ReadonlyMap<string, string>) {
    const next = calls(path);
    let cursor = 0;
    for (const call of old) {
      const target = mapped.get(call) ?? call;
      const found = next.indexOf(target, cursor);
      assert(found >= cursor, `${path}: assertion lost or reordered: ${call}`);
      cursor = found + 1;
    }
  }
  verifyMapping(current, admission);
  const r10Admission = new Map(admission);
  r10Admission.set(
    "assert.equal(json('scripts/runtime.json').version, 'game-project/3')",
    "assert.equal(json('scripts/runtime.json').version, expectedManifest.version)",
  );
  verifyMapping(original, r10Admission);
  return {
    original,
    archivedOriginal: r10AuthoringSnapshot,
    current,
    historicalFailure,
    originalSourceSha256: hashFile(r10AuthoringSnapshot),
    revisedR10SourceSha256: hashFile(original),
    originalAssertionsUnchanged: 56,
    retainedBehaviorAssertionsInNewSdkCase: 54,
    retainedBehaviorAssertionsInRevisedR10: 54,
    newSdkAdmissionMapping: Object.fromEntries(admission),
    revisedR10AdmissionMapping: Object.fromEntries(r10Admission),
    originalTestQualification: 'FAIL_OBSOLETE_ADMISSION_NOT_ACCEPTED',
    scope:
      'new current-SDK case retains ordered semantic, permission, transaction, rollback, resource and process assertions; original identity and historical failure remain intact',
  };
}
