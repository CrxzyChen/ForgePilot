import { commandError } from '../commands/command-result.ts';
import type { CommandError } from '../contracts/commands/result.ts';
import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';

const maxReturnedBytes = 1024 * 1024;
const exceeded = new Error('MCP error response exceeds its byte budget.');
const invalid = new Error('MCP error response is not plain JSON.');
type Failure = CommandError & { ok: false };

function omission(value: Failure): 'OMITTED_OVER_BUDGET' | 'OMITTED_INVALID' | undefined {
  try {
    assertJsonReturnBudget(value, maxReturnedBytes, {
      exceeded: () => exceeded,
      invalid: () => invalid,
    });
    return undefined;
  } catch (error) {
    if (error === exceeded) return 'OMITTED_OVER_BUDGET';
    if (error === invalid) return 'OMITTED_INVALID';
    throw error;
  }
}

/** Bound only the MCP exception DTO. Domain failures and other adapters retain
 * their original evidence; omitted details are not claimed to be persisted. */
export function mcpErrorResult(error: unknown): Failure {
  const original: Failure = { ok: false, ...commandError(error) };
  const diagnosticsStatus = omission(original);
  if (!diagnosticsStatus) return original;
  const details = { diagnosticsStatus, maxReturnedBytes };
  const withoutDetails = { ...original, details };
  const messageStatus = omission(withoutDetails);
  if (!messageStatus) return withoutDetails;
  const withoutMessage = {
    ...withoutDetails,
    message: 'Operation failed; error text exceeds the return budget or is invalid.',
    details: { ...details, messageStatus },
  };
  const originalCodeStatus = omission(withoutMessage);
  if (!originalCodeStatus) return withoutMessage;
  // Domain codes are normally fixed constants; a malformed oversized code must
  // not let the fallback itself bypass admission.
  const fallback: Failure = {
    ...withoutMessage,
    code: 'COMMAND_EXECUTION_FAILED',
    details: { ...withoutMessage.details, originalCodeStatus },
  };
  if (omission(fallback)) throw new Error('Fixed MCP error fallback is invalid.');
  return fallback;
}
