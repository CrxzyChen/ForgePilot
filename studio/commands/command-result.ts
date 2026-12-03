import type { CommandError, CommandResult } from '../contracts/commands/result.ts';
import { AnimationSourceError } from '../contracts/animation-source.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { ProjectError } from '../contracts/project.ts';
import { NativeCompileError } from '../contracts/native-compile-error.ts';

/** Transport adapters project the same domain failure without dropping diagnostics. */
export function commandError(
  error: unknown,
  fallbackCode = 'COMMAND_EXECUTION_FAILED',
): CommandError {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof AnimationSourceError)
    return {
      code: error.diagnostics[0]?.code ?? fallbackCode,
      message,
      details: error.diagnostics,
    };
  if (error instanceof ModelDocumentError)
    return { code: error.diagnostic.code, message, details: error.diagnostic };
  if (error instanceof NativeCompileError)
    return { code: error.code, message, details: error.diagnosticDetails };
  if (error instanceof ProjectError)
    return { code: error.code, message, details: error.details };
  return { code: fallbackCode, message };
}

export function commandResult<T>(
  operation: () => T | Promise<T>,
): Promise<CommandResult<T>> {
  return Promise.resolve()
    .then(operation)
    .then((value) => ({ ok: true as const, value }))
    .catch((error: unknown) => ({
      ok: false as const,
      error: commandError(error),
    }));
}
