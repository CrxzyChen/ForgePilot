import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import { ProjectError } from '../contracts/project.ts';
import { admitMcpMediaEnvelope } from './mcp-media-admission.ts';

const metadataBytes = 4096;
const metadataError = new Error('Invalid MCP request metadata.');
const dataBytes: Readonly<Record<string, number>> = {
  'component.types': 1048576,
  'runtime.sdk.describe': 1048576,
  'diagnostics.list': 1048576,
  'runtime.read_trace': 1048576,
  'runtime.read_costs': 1048576,
  'player.diagnostics.start': 1048576,
  'player.diagnostics.status': 1048576,
  'player.diagnostics.read': 1048576,
  'player.diagnostics.stop': 1048576,
  'player.diagnostics.audio': 1048576,
  'player.diagnostics.renderer': 1048576,
  'player.diagnostics.gpu': 1048576,
  'player.diagnostics.controller-gpu': 1048576,
  'player.diagnostics.mesh-uploads': 1048576,
  'player.diagnostics.animation-source': 32768,
  'player.diagnostics.frame-source': 16384,
  'player.diagnostics.frame-uploads': 1048576,
  'player.diagnostics.controller-uploads': 1048576,
  'player.diagnostics.static-uploads': 1048576,
  'player.diagnostics.uploads': 1048576,
  'player.diagnostics.source': 1048576,
  'player.diagnostics.controller-source': 16384,
  'player.diagnostics.mesh-source': 1048576,
  'player.diagnostics.static-source': 1048576,
  'replay.run': 1048576,
  'test.run': 2097152,
  'test.result': 2097152,
  'build.windows': 262144,
  'build.native': 262144,
  'build.read_report': 262144,
};
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Check before dispatch: even a rejected reply must not echo an unbounded ID. */
export function validMcpRequestMetadata(request: unknown): boolean {
  if (!record(request)) return false;
  const id = request.id;
  if (id !== undefined && id !== null && typeof id !== 'string' &&
    !(typeof id === 'number' && Number.isFinite(id))) return false;
  const meta = record(request.params) && record(request.params._meta)
    ? request.params._meta : undefined;
  const progressToken = meta?.progressToken;
  if (progressToken !== undefined && typeof progressToken !== 'string' &&
    !(typeof progressToken === 'number' && Number.isSafeInteger(progressToken))) return false;
  try {
    assertJsonReturnBudget({ id, progressToken }, metadataBytes, {
      exceeded: () => metadataError, invalid: () => metadataError,
    });
    return true;
  } catch (error) {
    if (error === metadataError) return false;
    throw error;
  }
}

/** The caller's stricter inner-data budget remains in force. Selected media
 * families account for raw capacity and Base64 separately; other success families
 * retain their separate, explicitly unqualified scope. */
export function admitMcpToolEnvelope(
  name: string,
  id: string | number | null | undefined,
  result: unknown,
  exception = false,
) {
  const response = { jsonrpc: '2.0', id, result };
  if (!exception && admitMcpMediaEnvelope(name, response)) return response;
  const budget = exception ? 1048576 : Object.hasOwn(dataBytes, name) ? dataBytes[name] : undefined;
  if (budget === undefined) return response;
  const maxEnvelopeBytes = 3 * budget + 8192;
  const details = { maxEnvelopeBytes, operationStatus: 'MAY_HAVE_COMPLETED', retry: 'RECONCILE_FIRST' };
  // Reserve the actual trailing LF; count both text and structuredContent,
  // including their different escaping, before final wire serialization.
  assertJsonReturnBudget(response, maxEnvelopeBytes - 1, {
    exceeded: () => new ProjectError(
      'MCP_RESPONSE_ENVELOPE_LIMIT',
      'Complete reply exceeds its envelope budget. The operation may already have completed; inspect state before retrying.',
      details,
    ),
    invalid: () => new ProjectError(
      'MCP_RESPONSE_ENVELOPE_INVALID',
      'Complete reply is not plain JSON. The operation may already have completed; inspect state before retrying.',
      details,
    ),
  });
  return response;
}
