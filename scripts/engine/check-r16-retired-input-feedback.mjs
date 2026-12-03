import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { transform } from 'esbuild';

const sourcePath = resolve('studio/electron/renderer/Workbench.tsx');
const source = readFileSync(sourcePath, 'utf8');
const matches = [...source.matchAll(/onInput={(\(input\) => \{[\s\S]*?\n              \})}/g)];
assert.equal(matches.length, 1);
const { code } = await transform(`const handler = (${matches[0][1]});`, { loader: 'ts', target: 'es2022' });
const names = ['window', 'runtime', 'runtimeStore', 'workspace', 'runtimeInputIdentity', 'setRuntimeInputFailure', 'onError', 'appendConsole', 'setBottomPanel', 'setBottomHeight'];
const make = new Function(...names, code + '\nreturn handler;');
function fixture() {
  const runtime = { status: 'running', sessionId: 'session:a', generation: 1 };
  let current = { ...runtime }, resolveReply, rejectReply;
  const response = new Promise((yes, no) => { resolveReply = yes; rejectReply = no; });
  const calls = [], feedback = [];
  const handler = make({ aiGameStudio: { workspace: { runtimeInput: (...args) => { calls.push(args); return response; } } } },
    runtime, { getLifecycle: () => current }, { root: 'project:a', inputActions: [] }, 'project:a:session:a:1',
    ...['failure', 'toast', 'console', 'panel', 'height'].map(sink => value => feedback.push({ sink, value })));
  return { calls, feedback, send: () => handler({ action: 'scene:next', value: 1, source: 'keyboard' }),
    current: value => { current = value; }, resolve: resolveReply, reject: rejectReply };
}
const error = { ok: false, error: { code: 'WORKSPACE_RUNTIME_INPUT_STALE', message: 'Input owner changed.' } };
const flush = () => new Promise(yes => setImmediate(yes));
const cases = [];
async function check(id, run) {
  try { await run(); cases.push({ id, status: 'PASS' }); }
  catch (error) { cases.push({ id, status: 'FAIL', error: String(error.stack ?? error) }); }
}
await check('current-owner-rejection-remains-visible-and-addressed', async () => {
  const f = fixture(); f.send(); f.resolve(error); await flush();
  assert.equal(f.calls.length, 1); assert.equal(f.feedback.length, 5);
  assert.deepEqual(f.calls[0][1], { projectRoot: 'project:a', sessionId: 'session:a', generation: 1 });
  assert.equal(f.feedback[0].value.identity, 'project:a:session:a:1');
});
await check('current-owner-transport-failure-remains-visible', async () => {
  const f = fixture(); f.send(); f.reject(Error('transport-failed')); await flush();
  assert.equal(f.feedback.length, 5); assert.match(f.feedback[1].value, /transport-failed/);
});
for (const [label, next] of [
  ['replacement-session', { status: 'running', sessionId: 'session:b', generation: 1 }],
  ['replacement-generation', { status: 'paused', sessionId: 'session:a', generation: 2 }],
  ['stopped-owner', { status: 'stopped', sessionId: 'session:a', generation: 1 }],
]) {
  await check(`${label}-does-not-publish-old-rejection`, async () => {
    const f = fixture(); f.send(); f.current(next); f.resolve(error); await flush();
    assert.equal(f.calls.length, 1); assert.deepEqual(f.feedback, []);
  });
}
await check('retired-owner-does-not-publish-late-transport-error', async () => {
  const f = fixture(); f.send(); f.current({ status: 'running', sessionId: 'session:b', generation: 1 });
  f.reject(Error('old-transport')); await flush(); assert.deepEqual(f.feedback, []);
});
await check('retired-render-callback-does-not-submit-or-retry-input', async () => {
  const f = fixture(); f.current({ status: 'running', sessionId: 'session:b', generation: 1 }); f.send();
  await flush(); assert.deepEqual(f.calls, []); assert.deepEqual(f.feedback, []);
});
await check('paused-current-owner-still-submits-and-surfaces-failure', async () => {
  const f = fixture(); f.current({ status: 'paused', sessionId: 'session:a', generation: 1 }); f.send();
  f.resolve(error); await flush(); assert.equal(f.calls.length, 1); assert.equal(f.feedback.length, 5);
});
const base = resolve('artifacts/engine-functional/r16-retired-input-feedback'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-'));
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
writeFileSync(join(out, 'Workbench-before-or-after.tsx'), source);
const result = { identity: 'r16-retired-input-feedback/1', status: cases.every(c => c.status === 'PASS') ? 'PASS' : 'FAIL', cases,
  scope: 'Execute the actual Workbench input callback with controlled owner changes and IPC completions. No host rejection, input retry, or UI error category is disabled.',
  hashes: { [sourcePath]: hash(sourcePath), [resolve(import.meta.filename)]: hash(import.meta.filename) },
  qualification: 'NOT_RUN', formalAdmission: false };
writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ path: join(out, 'result.json'), status: result.status, passed: cases.filter(c => c.status === 'PASS').length, total: cases.length }));
process.exitCode = result.status === 'PASS' ? 0 : 1;
