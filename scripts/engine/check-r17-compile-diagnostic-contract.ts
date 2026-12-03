import assert from 'node:assert/strict';
import { NativeCompileError, NATIVE_COMPILE_DIAGNOSTIC_BYTES as limit, type NativeCompileDiagnostic } from '../../studio/contracts/native-compile-error.ts';
import { ProjectError } from '../../studio/contracts/project.ts';
import { commandError } from '../../studio/commands/command-result.ts';
import { runEngineGate } from './evidence.ts';

const row = (message: string): NativeCompileDiagnostic => ({ path: 'scripts/中文😀.ts', code: 'TS1109', message, severity: 'error', source: 'typescript', location: { status: 'UNAVAILABLE' } });
const make = (rows: Iterable<NativeCompileDiagnostic>, path = 'scripts/中文😀.ts') => new NativeCompileError(path, ['legacy message'], rows);
const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');
await runEngineGate('R17', 'r17-studio-ai-delivery/1', 'compile-diagnostic-contract', 'BASELINE', [
  { id: 'legacy-domain-error-and-unavailable-source-location', run() {
    const error = make([row('中文😀\r\n\t"\\\ud800')]);
    assert(error instanceof ProjectError);
    assert.deepEqual({ name: error.name, message: error.message, code: error.code, details: error.details }, { name: 'ProjectError', message: 'scripts/中文😀.ts', code: 'NATIVE_COMPILE_FAILED', details: ['legacy message'] });
    assert.deepEqual(commandError(error), { code: error.code, message: error.message, details: error.diagnosticDetails });
    assert.deepEqual(error.diagnosticDetails, { version: 'native-compile-diagnostics/1', path: error.message, diagnosticsStatus: 'COMPLETE', maxReturnedBytes: limit, diagnostics: [row('中文😀\r\n\t"\\\ud800')] });
    return { legacyFieldsUnchanged: true, unavailableNotInvented: true };
  } },
  { id: 'exact-utf8-limit-and-single-byte-overflow-without-partial-list', run() {
    const prefix = '中文😀\r\n\t"\\\ud800';
    const padding = limit - size(make([row(prefix)]).diagnosticDetails);
    const exact = make([row(prefix + 'x'.repeat(padding))]).diagnosticDetails;
    assert.equal(exact.diagnosticsStatus, 'COMPLETE'); assert.equal(size(exact), limit);
    const over = make([row(prefix + 'x'.repeat(padding + 1))]).diagnosticDetails;
    assert.equal(over.diagnosticsStatus, 'OMITTED_OVER_BUDGET'); assert(!('diagnostics' in over)); assert(size(over) <= limit);
    const two = make([row('first'), row('x'.repeat(limit))]).diagnosticDetails;
    assert.equal(two.diagnosticsStatus, 'OMITTED_OVER_BUDGET'); assert(!('diagnostics' in two));
    const a = row('first'), b = row(prefix);
    const remaining = limit - size(make([a, b]).diagnosticDetails);
    assert.equal(size(make([a, row(prefix + 'x'.repeat(remaining))]).diagnosticDetails), limit);
    assert.equal(make([a, row(prefix + 'x'.repeat(remaining + 1))]).diagnosticDetails.diagnosticsStatus, 'OMITTED_OVER_BUDGET');
    return { exactBytes: limit, overflowBytes: limit + 1, multiRowCommaCharged: true, wholeListOmitted: true };
  } },
  { id: 'oversized-row-stops-lazy-enumeration-before-following-row', run() {
    let visited = 0;
    function* rows() { visited++; yield row('x'.repeat(limit)); visited++; throw new Error('must not enumerate beyond overflow'); }
    assert.equal(make(rows()).diagnosticDetails.diagnosticsStatus, 'OMITTED_OVER_BUDGET'); assert.equal(visited, 1);
    return { visited, boundedAdmission: true };
  } },
  { id: 'invalid-json-row-and-oversized-path-use-explicit-omission', run() {
    const cyclic = row('invalid') as NativeCompileDiagnostic & { cycle?: unknown }; cyclic.cycle = cyclic;
    const invalid = make([row('valid'), cyclic]).diagnosticDetails;
    assert.equal(invalid.diagnosticsStatus, 'OMITTED_INVALID'); assert(!('diagnostics' in invalid)); assert(size(invalid) <= limit);
    const large = make([], '中'.repeat(limit)).diagnosticDetails;
    assert.equal(large.diagnosticsStatus, 'OMITTED_OVER_BUDGET'); assert('pathStatus' in large && large.pathStatus === 'OMITTED_OVER_BUDGET'); assert(!('path' in large)); assert(size(large) <= limit);
    return { invalidOmitted: true, largePathOmitted: true };
  } },
], [process.argv[1]!, 'docs/design/R17-COMPILE-DIAGNOSTIC-CONTRACT-v1.json', 'studio/contracts/native-compile-error.ts', 'studio/contracts/json-return-budget.ts', 'studio/contracts/project.ts', 'studio/commands/command-result.ts']);
