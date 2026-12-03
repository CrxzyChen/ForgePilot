import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import ts from 'typescript';

/** Test wiring can follow relocated composition; its original assertions cannot disappear. */
export function retainedHostAssertions(current: string, original: string) {
  function assertions(path: string) {
    const source = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const result: string[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isCallExpression(node) &&
        /^assert(?:\.|$)/u.test(node.expression.getText(source))
      )
        result.push(node.getText(source));
      ts.forEachChild(node, visit);
    };
    visit(source);
    return result;
  }
  const expected = assertions(original),
    actual = assertions(current);
  assert(expected.length > 0, 'original assertion source must not be empty');
  assert.deepEqual(actual, expected, 'original host assertion calls changed');
  return {
    current,
    original,
    assertions: actual.length,
    assertionSha256: createHash('sha256')
      .update(JSON.stringify(actual))
      .digest('hex'),
    scope:
      'Original TS assert call text and order; execution is proven separately',
  };
}
