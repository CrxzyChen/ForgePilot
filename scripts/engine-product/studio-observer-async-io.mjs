/** Sequential observation writes: never block the ordinary Electron main loop. */
import assert from 'node:assert/strict';
import ts from 'typescript';

export function observerAssertions(source) {
  const file = ts.createSourceFile('probe.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), result = [];
  function visit(node) {
    if (ts.isCallExpression(node) && /^assert(?:\.|$)/u.test(node.expression.getText(file))) result.push(node.getText(file));
    ts.forEachChild(node, visit);
  }
  visit(file); return result;
}

export function asynchronousObservationSource(original, moduleUrl) {
  let source = original;
  const edits = [];
  function replace(before, after) {
    assert.equal(source.split(before).length, 2, before);
    source = source.replace(before, () => after); edits.push({ before, after });
  }
  replace("import {writeFileSync,existsSync} from 'node:fs';", "import {existsSync} from 'node:fs';import {createObservationWriter} from " + JSON.stringify(moduleUrl) + ';');
  replace("const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));",
    'const observationWriter=createObservationWriter(out);const write=observationWriter.json,writeBlob=observationWriter.blob;');
  // Select real call nodes, never occurrences inside embedded renderer source.
  const file = ts.createSourceFile('probe.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS), positions = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ['write', 'writeFileSync'].includes(node.expression.getText(file))) {
      assert(ts.isExpressionStatement(node.parent), 'Unexpected observer write expression');
      positions.push({ start: node.getStart(file), end: node.expression.end,
        replacement: node.expression.getText(file) === 'write' ? 'await write' : 'await writeBlob' });
    }
    ts.forEachChild(node, visit);
  }
  visit(file); assert(positions.length >= 12);
  const beforeAwait = source;
  for (const p of positions.sort((a, b) => b.start - a.start)) source = source.slice(0, p.start) + p.replacement + source.slice(p.end);
  edits.push({ before: beforeAwait, after: source });
  replace('generation:s.generation}});void 0', 'generation:s.generation,diagnostics:s.diagnostics,hostScheduleOverload:s.hostScheduleOverload}});void 0');
  replace("failure=String(e.stack??e);await write('failure-state'", "failure=String(e.stack??e);await write('failure-runtime',await js('window.lifecycleRuntime').catch(e=>String(e)));await write('failure-state'");
  assert.deepEqual(observerAssertions(source), observerAssertions(original));
  let reversed = source;
  for (const edit of [...edits].reverse()) {
    assert.equal(reversed.split(edit.after).length, 2);
    reversed = reversed.replace(edit.after, () => edit.before);
  }
  assert.equal(reversed, original);
  return { source, edits, writeCalls: positions.length, originalAssertions: observerAssertions(original).length };
}
