import { NativeCompileError } from '../contracts/native-compile-error.ts';
/** Trusted engine channel; never accepted from a game or tool argument. */
export const RUNTIME_OWNER_PROTOCOL = 'studio-runtime-owner/1' as const;
export const runtimeOwnerLimits = Object.freeze({
  commands: 16, releases: 256, publications: 64, messageBytes: 4 * 1024 * 1024,
  pendingBytes: 64 * 1024 * 1024, commandMs: 30_000, publicationMs: 5000,
});
export function runtimeOwnerError(error: unknown) {
  const e = error as { code?: string; message?: string; details?: unknown };
  const details = error instanceof NativeCompileError ? error.diagnosticDetails : e?.details;
  return { code: e?.code ?? 'RUNTIME_OWNER_FAILED',
    message: e?.message ?? String(error), ...(details === undefined ? {} : { details }) };
}
