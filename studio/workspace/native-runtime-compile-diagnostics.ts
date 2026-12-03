import { NativeCompileError, NATIVE_COMPILE_DIAGNOSTIC_BYTES } from '../contracts/native-compile-error.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import { ProjectError } from '../contracts/project.ts';
import type { RuntimeSessionSummary } from './workspace-types.ts';

type Diagnostic = NonNullable<RuntimeSessionSummary['diagnostics']>[number];
type Omission = 'OMITTED_OVER_BUDGET' | 'OMITTED_INVALID';
const limit = NATIVE_COMPILE_DIAGNOSTIC_BYTES;
const over = new Error('Runtime compiler diagnostics exceed their byte budget.');
const invalid = new Error('Invalid compiler diagnostic DTO.');
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
const admit = (value: unknown, bytes = limit) => assertJsonReturnBudget(value, bytes, {
  exceeded: () => over, invalid: () => invalid,
});
const freeze = (rows: Diagnostic[]) => Object.freeze(rows.map(row => Object.freeze(row)));

function omitted(status: Omission, path: string, tick: number) {
  const rows: Diagnostic[] = [{
    code: 'NATIVE_COMPILE_FAILED', message: `Compiler diagnostics omitted: ${status}.`,
    severity: 'error', tick, phase: 'game-runtime', systemId: null, objectId: null, moduleId: null,
    file: path, line: 0, column: 0, locationStatus: 'UNAVAILABLE', diagnosticsStatus: status,
  }];
  try { admit(rows); } catch (error) {
    if (error !== over) throw error;
    rows[0]!.file = '';
    rows[0]!.pathStatus = 'OMITTED_OVER_BUDGET';
    admit(rows);
  }
  return freeze(rows);
}

/** Failure-only projection. Admit before retaining; never keep live input DTOs.
 * Other runtime failures retain their existing summary projection. */
export function nativeRuntimeCompileDiagnostics(error: unknown, tick: number): readonly Readonly<Diagnostic>[] | undefined {
  if (!(error instanceof ProjectError) || error.code !== 'NATIVE_COMPILE_FAILED') return undefined;
  const details: unknown = error instanceof NativeCompileError ? error.diagnosticDetails : error.details;
  const path = record(details) && typeof details.path === 'string' ? details.path : '';
  try {
    admit(details);
    if (!record(details) || details.version !== 'native-compile-diagnostics/1' || details.maxReturnedBytes !== limit) throw invalid;
    if (details.diagnosticsStatus === 'OMITTED_OVER_BUDGET' || details.diagnosticsStatus === 'OMITTED_INVALID')
      return omitted(details.diagnosticsStatus, path, tick);
    if (details.diagnosticsStatus !== 'COMPLETE' || typeof details.path !== 'string' || !Array.isArray(details.diagnostics) || !details.diagnostics.length) throw invalid;
    const rows: Diagnostic[] = [];
    let bytes = 2;
    const encoder = new TextEncoder();
    for (const item of details.diagnostics) {
      if (!record(item) || item.path !== path || typeof item.code !== 'string' || !/^TS\d+$/.test(item.code) || typeof item.message !== 'string' || item.severity !== 'error' || item.source !== 'typescript' || !record(item.location)) throw invalid;
      const location = item.location;
      let positions: Pick<Diagnostic, 'line' | 'column' | 'endLine' | 'endColumn' | 'locationStatus'>;
      if (location.status === 'UNAVAILABLE') positions = { line: 0, column: 0, locationStatus: 'UNAVAILABLE' };
      else if (location.status === 'AVAILABLE' && positive(location.line) && positive(location.column) && positive(location.endLine) && positive(location.endColumn) && (location.endLine > location.line || location.endLine === location.line && location.endColumn >= location.column))
        positions = { line: location.line, column: location.column, endLine: location.endLine, endColumn: location.endColumn, locationStatus: 'AVAILABLE' };
      else throw invalid;
      const row: Diagnostic = {
        code: item.code, message: item.message, severity: 'error', tick, phase: 'game-runtime',
        systemId: null, objectId: null, moduleId: null, file: path,
        ...positions, diagnosticsStatus: 'COMPLETE',
      };
      const comma = rows.length ? 1 : 0;
      admit(row, limit - bytes - comma);
      bytes += comma + encoder.encode(JSON.stringify(row)).byteLength;
      rows.push(row);
    }
    return freeze(rows);
  } catch (failure) {
    if (failure !== over && failure !== invalid) throw failure;
    return omitted(failure === over ? 'OMITTED_OVER_BUDGET' : 'OMITTED_INVALID', path, tick);
  }
}
