import type {
  PlayerSaveRequest,
  PlayerSaveReceipt,
} from '../contracts/player-save-data.ts';
import { PlayerSaveStore } from './player-save-store.ts';
import { ProjectError } from '../contracts/project.ts';

/** Called by the owning runtime host, never inside deterministic simulation. */
export function executePlayerSaveRequests(
  store: PlayerSaveStore,
  requests: PlayerSaveRequest[],
): PlayerSaveReceipt[] {
  if (!Array.isArray(requests) || requests.length > 16)
    throw new ProjectError(
      'SAVE_REQUEST_INVALID',
      'Invalid save request batch.',
    );
  const ids = new Set<string>();
  // Validate the whole batch before performing any writes.
  for (const request of requests) {
    if (
      !request ||
      typeof request.requestId !== 'string' ||
      !/^[a-z0-9][a-z0-9:_/-]{0,127}$/i.test(request.requestId) ||
      ids.has(request.requestId) ||
      !['write', 'read'].includes(request.operation) ||
      typeof request.slot !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(request.slot) ||
      !Number.isSafeInteger(request.tick) ||
      request.tick < 0
    )
      throw new ProjectError(
        'SAVE_REQUEST_INVALID',
        'Invalid or duplicate save request.',
      );
    ids.add(request.requestId);
  }
  return requests.map((request) => {
    const identity = { requestId: request.requestId, slot: request.slot };
    try {
      return request.operation === 'write'
        ? {
            ...identity,
            status: 'saved' as const,
            ...store.write(request.slot, request.dataVersion!, request.data),
          }
        : { ...identity, ...store.read(request.slot) };
    } catch (error) {
      return {
        ...identity,
        status: 'failed' as const,
        code: error instanceof ProjectError ? error.code : 'SAVE_IO_FAILED',
        message:
          error instanceof Error ? error.message : 'Save operation failed.',
      };
    }
  });
}
