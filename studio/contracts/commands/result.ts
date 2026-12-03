/** Stable error envelope shared by command adapters. Domain details remain explicit payloads. */
export type CommandError = {
  code: string;
  message: string;
  details?: unknown;
};

export type CommandResult<T> =
  { ok: true; value: T } | { ok: false; error: CommandError };
