import assert from 'node:assert/strict';
import { NativeCompileError, NATIVE_COMPILE_DIAGNOSTIC_BYTES as limit, type NativeCompileDiagnostic } from '../../studio/contracts/native-compile-error.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { nativeRuntimeCompileDiagnostics as project } from '../../studio/workspace/native-runtime-compile-diagnostics.ts';
import { runEngineGate } from './evidence.ts';

const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const row = (message = 'Expression expected.'): NativeCompileDiagnostic => ({ path: 'scripts/中文😀.ts', code: 'TS1109', message, severity: 'error', source: 'typescript', location: { status: 'AVAILABLE', line: 3, column: 52, endLine: 3, endColumn: 53 } });
const details = (rows: unknown[]) => ({ version: 'native-compile-diagnostics/1', path: 'scripts/中文😀.ts', diagnosticsStatus: 'COMPLETE', maxReturnedBytes: limit, diagnostics: rows });
const error = (value: unknown) => new ProjectError('NATIVE_COMPILE_FAILED', 'scripts/中文😀.ts', value);
const expectOmitted = (value: unknown, status: string) => {
  const rows = project(error(value), 7)!;
  assert.equal(rows.length, 1); assert.equal(rows[0]!.code, 'NATIVE_COMPILE_FAILED'); assert.equal(rows[0]!.diagnosticsStatus, status);
  assert.equal(rows[0]!.locationStatus, 'UNAVAILABLE'); assert.equal(rows[0]!.line, 0); assert(!('endLine' in rows[0]!)); assert(size(rows) <= limit);
  return rows;
};
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'compile-state-contract', 'BASELINE', [
  { id: 'exact-rows-direct-and-worker-error-with-detached-frozen-storage', run() {
    const input = details([row()]), direct = new NativeCompileError(input.path, ['Expression expected.'], [row()]);
    const projected = project(error(input), 7)!;
    assert.deepEqual(project(direct, 7), projected);
    assert.deepEqual(projected, [{ code: 'TS1109', message: 'Expression expected.', severity: 'error', tick: 7, phase: 'game-runtime', systemId: null, objectId: null, moduleId: null, file: input.path, line: 3, column: 52, endLine: 3, endColumn: 53, locationStatus: 'AVAILABLE', diagnosticsStatus: 'COMPLETE' }]);
    (input.diagnostics[0] as NativeCompileDiagnostic).message = 'external mutation';
    assert.equal(projected[0]!.message, 'Expression expected.');
    assert(Object.isFrozen(projected) && Object.isFrozen(projected[0]));
    assert.throws(() => { (projected[0] as { message: string }).message = 'mutation'; }, TypeError);
    const unavailable = row(); unavailable.location = { status: 'UNAVAILABLE' };
    const mapped = project(error(details([unavailable])), 0)!;
    assert.equal(mapped[0]!.locationStatus, 'UNAVAILABLE'); assert.equal(mapped[0]!.column, 0); assert(!('endLine' in mapped[0]!));
    return { directAndWorkerParity: true, detachedFrozen: true, unavailableExplicit: true };
  } },
  { id: 'exact-utf8-output-boundary-and-metadata-expansion-overflow', run() {
    const prefix = '中文😀\r\n\t"\\\ud800';
    const rows = Array.from({ length: 10 }, () => row(prefix));
    const initial = project(error(details(rows)), 7)!;
    const padding = limit - size(initial);
    rows[9]!.message += 'x'.repeat(padding);
    assert(size(details(rows)) < limit, 'Input must fit: this probes the larger mapped array.');
    const exact = project(error(details(rows)), 7)!;
    assert.equal(exact.length, 10); assert.equal(size(exact), limit);
    rows[9]!.message += 'x';
    assert(size(details(rows)) < limit);
    expectOmitted(details(rows), 'OMITTED_OVER_BUDGET');
    return { exactArrayBytes: limit, overflowArrayBytes: limit + 1, sourceDtoFits: true, wholeListOmitted: true };
  } },
  { id: 'invalid-input-and-existing-omission-preserve-explicit-reason', run() {
    const malformed = row(); malformed.location = { status: 'AVAILABLE', line: 0, column: 1, endLine: 1, endColumn: 1 };
    expectOmitted(details([row(), malformed]), 'OMITTED_INVALID');
    expectOmitted(details([]), 'OMITTED_INVALID');
    expectOmitted({ ...details([row()]), version: 'unknown' }, 'OMITTED_INVALID');
    const cyclic = details([row()]) as ReturnType<typeof details> & { cycle?: unknown }; cyclic.cycle = cyclic;
    expectOmitted(cyclic, 'OMITTED_INVALID');
    expectOmitted(details([row('x'.repeat(limit))]), 'OMITTED_OVER_BUDGET');
    for (const status of ['OMITTED_INVALID', 'OMITTED_OVER_BUDGET']) expectOmitted({ version: 'native-compile-diagnostics/1', path: 'scripts/中文😀.ts', diagnosticsStatus: status, maxReturnedBytes: limit }, status);
    const large = expectOmitted({ ...details([row()]), path: '中'.repeat(limit) }, 'OMITTED_OVER_BUDGET');
    assert.equal(large[0]!.file, ''); assert.equal(large[0]!.pathStatus, 'OMITTED_OVER_BUDGET');
    return { invalidControls: 4, explicitOmissionStatuses: 2, oversizedInputAndPath: true };
  } },
  { id: 'non-compiler-errors-keep-the-original-summary-path', run() {
    for (const item of [new Error('failure'), new ProjectError('NATIVE_RESOURCE_HASH_MISMATCH', 'clip:neutral'), new ProjectError('NATIVE_STUDIO_FAILED', 'failure', details([row()])), null]) assert.equal(project(item, 0), undefined);
    return { unaffectedKinds: 4 };
  } },
], [process.argv[1]!, 'docs/design/R17-COMPILE-STATE-DIAGNOSTIC-CONTRACT-v1.json', 'studio/workspace/native-runtime-compile-diagnostics.ts', 'studio/workspace/workspace-types.ts', 'studio/contracts/native-compile-error.ts', 'studio/contracts/json-return-budget.ts', 'studio/contracts/project.ts']);
