import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';

export const NATIVE_COMPILE_DIAGNOSTIC_BYTES = 1024 * 1024;

export type NativeCompileDiagnostic = {
  path: string;
  code: string;
  message: string;
  severity: 'error';
  source: 'typescript';
  location:
    | { status: 'AVAILABLE'; line: number; column: number; endLine: number; endColumn: number }
    | { status: 'UNAVAILABLE' };
};

function boundedDetails(path: string, diagnostics: Iterable<NativeCompileDiagnostic>) {
  const over = new Error('Native compile diagnostic details exceed the byte budget.');
  const invalid = new Error('Native compile diagnostic details are not plain JSON.');
  const admit = (value: unknown, maxBytes: number) => assertJsonReturnBudget(value, maxBytes, {
    exceeded: () => over,
    invalid: () => invalid,
  });
  const rows: NativeCompileDiagnostic[] = [];
  const complete = {
    version: 'native-compile-diagnostics/1', path,
    diagnosticsStatus: 'COMPLETE', maxReturnedBytes: NATIVE_COMPILE_DIAGNOSTIC_BYTES,
    diagnostics: rows,
  };
  try {
    admit(complete, NATIVE_COMPILE_DIAGNOSTIC_BYTES);
    let bytes = utf8ByteLength(JSON.stringify(complete));
    for (const row of diagnostics) {
      const comma = rows.length ? 1 : 0;
      // Admit before serializing or retaining a row; total work is linear in rows.
      admit(row, NATIVE_COMPILE_DIAGNOSTIC_BYTES - bytes - comma);
      bytes += comma + utf8ByteLength(JSON.stringify(row));
      rows.push(row);
    }
    return complete;
  } catch (error) {
    if (error !== over && error !== invalid) throw error;
    const omitted = {
      version: 'native-compile-diagnostics/1',
      diagnosticsStatus: error === over ? 'OMITTED_OVER_BUDGET' : 'OMITTED_INVALID',
      maxReturnedBytes: NATIVE_COMPILE_DIAGNOSTIC_BYTES,
    };
    try {
      admit({ ...omitted, path }, NATIVE_COMPILE_DIAGNOSTIC_BYTES);
      return { ...omitted, path };
    } catch (pathError) {
      if (pathError !== over && pathError !== invalid) throw pathError;
      return { ...omitted, pathStatus: 'OMITTED_OVER_BUDGET' };
    }
  }
}

/** Direct compiler callers retain the original code/message/details contract.
 * Command transports use the separately bounded, versioned diagnostic DTO. */
export class NativeCompileError extends ProjectError {
  readonly diagnosticDetails: ReturnType<typeof boundedDetails>;

  constructor(path: string, messages: string[], diagnostics: Iterable<NativeCompileDiagnostic>) {
    super('NATIVE_COMPILE_FAILED', path, messages);
    this.diagnosticDetails = boundedDetails(path, diagnostics);
  }
}
