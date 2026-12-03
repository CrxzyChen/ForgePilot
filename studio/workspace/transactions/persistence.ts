import { mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

/** Retire only this write's unpublished file; keep the original failure/code. */
export function retireFailedTransactionWrite(temporary: string, failure: unknown): never {
  try {
    rmSync(temporary, { force: true });
  } catch (cleanupFailure) {
    const error = new AggregateError(
      [failure, cleanupFailure],
      `Transaction write failed and temporary-file cleanup failed: ${temporary}`,
      { cause: failure },
    );
    Object.assign(error, {
      code: (failure as NodeJS.ErrnoException | null)?.code,
      temporary,
    });
    throw error;
  }
  throw failure;
}

/** Returns the exact successfully persisted text for owners that bind a digest. */
export function writeAtomicJson(path: string, value: unknown): string {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  const text = `${JSON.stringify(value, null, 2)}\n`;
  try {
    writeFileSync(temporary, text, 'utf8');
    renameSync(temporary, path);
  } catch (error) {
    retireFailedTransactionWrite(temporary, error);
  }
  return text;
}
