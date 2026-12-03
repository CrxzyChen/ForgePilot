import { assertJsonReturnBudget } from '../contracts/json-return-budget.ts';
import { ProjectError } from '../contracts/project.ts';

// Preserve the existing raw PNG capacities of the producing domains. The rest
// of the complete wire reply gets the same reserve as a standard 1 MiB result.
const families: Readonly<Record<string, { images: number; imageBytes: number }>> = {
  'model.observe': { images: 5, imageBytes: 20 * 1024 * 1024 },
  'build.verify_package': { images: 1, imageBytes: 32 * 1024 * 1024 },
  'build.read_verification': { images: 1, imageBytes: 32 * 1024 * 1024 },
};
const nonImageEnvelopeBytes = 3 * 1024 * 1024 + 8192;
export const isMcpMediaTool = (name: string): boolean => Object.hasOwn(families, name);
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const sextet = (code: number): number =>
  code >= 65 && code <= 90 ? code - 65 :
  code >= 97 && code <= 122 ? code - 71 :
  code >= 48 && code <= 57 ? code + 4 : code === 43 ? 62 : code === 47 ? 63 : -1;

/** Account for Base64 without decoding or constructing a second full envelope.
 * Domain hash/PNG validation still owns pixels; this is wire admission only. */
export function admitMcpMediaEnvelope(name: string, response: { result: unknown }): boolean {
  if (!isMcpMediaTool(name)) return false;
  const budget = families[name]!;
  const maxBase64Bytes = 4 * Math.ceil(budget.imageBytes / 3);
  const details = {
    maxEnvelopeBytes: budget.images * maxBase64Bytes + nonImageEnvelopeBytes,
    maxImageBytes: budget.imageBytes, maxImages: budget.images, nonImageEnvelopeBytes,
    operationStatus: 'MAY_HAVE_COMPLETED', retry: 'RECONCILE_FIRST',
  };
  const errors = {
    exceeded: () => new ProjectError('MCP_RESPONSE_ENVELOPE_LIMIT', 'Media reply exceeds its wire budget. Inspect durable state before retrying.', details),
    invalid: () => new ProjectError('MCP_RESPONSE_ENVELOPE_INVALID', 'Media reply is not a valid bounded PNG envelope. Inspect durable state before retrying.', details),
  };
  const result = response.result;
  if (!record(result) || !Array.isArray(result.content)) throw errors.invalid();
  let images = 0;
  const content = result.content.map((item: unknown) => {
    if (!record(item)) throw errors.invalid();
    if (item.type !== 'image') return item;
    if (++images > budget.images) throw errors.exceeded();
    if (item.mimeType !== 'image/png' || typeof item.data !== 'string' || !item.data.length)
      throw errors.invalid();
    const data = item.data;
    if (data.length > maxBase64Bytes) throw errors.exceeded();
    if (data.length % 4) throw errors.invalid();
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
    if (data.length / 4 * 3 - padding > budget.imageBytes) throw errors.exceeded();
    for (let i = 0; i < data.length - padding; i++)
      if (sextet(data.charCodeAt(i)) < 0) throw errors.invalid();
    // Require the unused bits of the final sextet to be zero as well.
    if (padding && (sextet(data.charCodeAt(data.length - padding - 1)) & (padding === 2 ? 15 : 3)))
      throw errors.invalid();
    return { ...item, data: '' };
  });
  if (!images) throw errors.invalid();
  // Valid Base64 is ASCII with no JSON escapes. Its exact contribution is its
  // length; image quotes/wrappers remain here. Count all other fields, including
  // duplicated metadata, and reserve LF before full serialization by the caller.
  assertJsonReturnBudget({ ...response, result: { ...result, content } }, nonImageEnvelopeBytes - 1, errors);
  return true;
}
