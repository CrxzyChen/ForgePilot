import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { hashFile, readJson } from './evidence.ts';

const adaptationPath = process.argv[2]; assert(adaptationPath);
const adaptation = readJson(adaptationPath);
assert.equal(hashFile(adaptation.originalActor), adaptation.originalSha256);
assert.equal(hashFile(adaptation.transformedPath), adaptation.transformedSha256);
const calls = path => {
  const source = readFileSync(path, 'utf8'), file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), result = [];
  function visit(node) {
    if (ts.isCallExpression(node) && (ts.isIdentifier(node.expression) && node.expression.text === 'assert' || ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'assert')) {
      const text = node.getText(file);
      result.push({ start: node.getStart(file), end: node.end, line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, sha256: createHash('sha256').update(text).digest('hex'), text });
    }
    ts.forEachChild(node, visit);
  }
  visit(file); return result;
};
const original = calls(adaptation.originalActor), transformed = calls(adaptation.transformedPath), mapping = [];
let cursor = 0;
for (const item of original) {
  while (cursor < transformed.length && transformed[cursor].sha256 !== item.sha256) cursor++;
  assert(cursor < transformed.length, `Original assertion missing or changed at line ${item.line}`);
  mapping.push({ originalLine: item.line, transformedLine: transformed[cursor].line, sha256: item.sha256 }); cursor++;
}
const result = { status: 'STATIC_ASSERTION_TEXT_PRESERVATION_ONLY', originalActor: adaptation.originalActor, originalSha256: adaptation.originalSha256, transformedActor: adaptation.transformedPath, transformedSha256: adaptation.transformedSha256, originalAssertionCalls: original.length, transformedAssertionCalls: transformed.length, mapping, originalAssertions: original, scope: 'Static syntax identity and ordered containment only; execution and failures require the separate actual control continuation report.', qualification: 'NOT_RUN', formalAdmission: false, actor: process.argv[1], actorSha256: hashFile(process.argv[1]), typescriptVersion: ts.version };
const path = join(adaptation.transformedPath, '..', 'assertions.json'); writeFileSync(path, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ path, originalAssertionCalls: original.length, additionalGuards: transformed.length - original.length, status: result.status }));
