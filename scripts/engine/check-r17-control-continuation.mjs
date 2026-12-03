import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { hashFile, readJson } from './evidence.ts';

const profilePath = 'docs/testing/R17-CONTROL-CONTINUATION-v1.json', profile = readJson(profilePath), actor = profile.originalActor;
const restoreProfilePath = 'docs/testing/R17-CONTROL-CONTINUATION-RESTORE-v1.json', restoreProfile = readJson(restoreProfilePath);
const base = resolve('artifacts/engine-functional/r17-control-continuation'); mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'adaptation-'));
const original = readFileSync(actor, 'utf8');
const newline = original.includes('\r\n') ? '\r\n' : '\n';
const historical = "  await assert.rejects(registry.executeAsync('test.run'), {\n    code: 'NATIVE_STUDIO_COMMAND_UNSUPPORTED',\n  });".replaceAll('\n', newline);
assert.equal(original.split(historical).length, 2);
const wrapped = `  let historicalAssertion;
  try {
${historical}
  } catch (conflict) {
    assert.equal(conflict.code, 'ERR_ASSERTION');
    assert.equal(conflict.actual?.code, 'TEST_SUITE_EMPTY');
    assert.equal(conflict.expected?.code, 'NATIVE_STUDIO_COMMAND_UNSUPPORTED');
    historicalAssertion = { status: 'FAIL', operation: 'test.run', actualCode: conflict.actual.code, expectedCode: conflict.expected.code, originalAssertionExecuted: true, acceptedAsCurrentPass: false };
  }
  assert(historicalAssertion, 'The frozen historical conflict changed; reevaluate its current contract.');`;
const replacements = [
  { before: historical, after: wrapped },
  { before: "resolve('artifacts/r10-native-studio-control-')", after: "resolve('artifacts/engine-functional/r17-control-continuation/actor-')" },
  { before: `'${restoreProfile.missingHistoricalPath}'`, after: `'${restoreProfile.currentPath}'` },
  { before: "  const report = {\n    status: 'PASS',".replaceAll('\n', newline), after: "  const report = {\n    identity: 'r17-control-continuation/1',\n    status: 'SCOPED_CONTROL_CONTINUATION_PASS_WITH_HISTORICAL_FAIL',\n    historicalAssertion,\n    originalActorStatus: 'FAIL',\n    qualification: 'NOT_RUN',\n    formalAdmission: false," },
];
let transformed = original;
for (const replacement of replacements) { assert.equal(transformed.split(replacement.before).length, 2); transformed = transformed.replace(replacement.before, replacement.after); }
// The historical assertion itself still executes literally, and only its
// explicitly identified incompatibility is caught. Other assertion text stays.
assert.equal(transformed.split(historical).length, 2);
const transformedPath = join(out, 'actor-source.ts'); writeFileSync(transformedPath, transformed);
const deps = await build({ entryPoints: [actor, 'studio/workspace/runtime-session-worker.ts', 'studio/server/engine-mcp-server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', write: false, outdir: join(out, 'unused'), metafile: true, logLevel: 'silent' });
const hashes = Object.fromEntries([...new Set([process.argv[1], profilePath, restoreProfilePath, restoreProfile.failedAdaptation, restoreProfile.currentPath, 'fixtures/r10/native-project/scripts/runtime.json', profile.originalFailure, profile.currentTestContract, profile.currentExecutionActor, profile.currentPreservationContract, actor, transformedPath, 'target/debug/kernelctl.exe', 'target/debug/game-runtime.exe', ...Object.keys(deps.metafile.inputs)])].map(p => [p, hashFile(p)]));
const adaptation = { identity: profile.identity, originalActor: actor, originalSha256: hashFile(actor), transformedPath, transformedSha256: hashFile(transformedPath), replacements, hashes, assertionsReplaced: false, oneHistoricalAssertionCaughtAndRecordedFail: true, qualification: 'NOT_RUN', formalAdmission: false };
const adaptationPath = join(out, 'adaptation.json'); writeFileSync(adaptationPath, JSON.stringify(adaptation, null, 2) + '\n');
console.log(JSON.stringify({ adaptation: adaptationPath }));
const url = pathToFileURL(resolve(actor)).href;
registerHooks({ load(specifier, context, nextLoad) { return specifier === url ? { format: 'module-typescript', source: transformed, shortCircuit: true } : nextLoad(specifier, context); } });
const deadline = setTimeout(() => { console.error('Control continuation exceeded its frozen timeout.'); process.exitCode = 1; }, profile.timeoutMs);
try { await import(url); for (const [p, h] of Object.entries(hashes)) assert.equal(hashFile(p), h, p); }
finally { clearTimeout(deadline); }
