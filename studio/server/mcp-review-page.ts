import type { ChangeFilePage } from '../contracts/commands/changesets.ts';
import { ProjectError } from '../contracts/project.ts';

export const REVIEW_ENVELOPE_BYTES = 256 * 1024;

export function mcpJsonResult(value: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    structuredContent: value,
    isError,
  };
}

/** Includes the actual request identity, both MCP representations, and wire LF. */
export function mcpResponseBytes(
  id: string | number | null | undefined,
  result: unknown,
): number {
  return Buffer.byteLength(
    JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n',
  );
}

/** Read-only projection. The domain has already verified proposal and file hashes. */
export function reviewFileResult(
  page: ChangeFilePage,
  id: string | number | null | undefined,
) {
  const full = mcpJsonResult(page);
  if (mcpResponseBytes(id, full) <= REVIEW_ENVELOPE_BYTES) return full;
  const oversized = () =>
    new ProjectError(
      'CHANGESET_REVIEW_ENVELOPE_EXCEEDED',
      'Review page metadata cannot fit the 256 KiB response envelope.',
    );
  const text = page.text;
  if (!text?.length) throw oversized();
  // Only prefixes ending at a Unicode boundary participate in the search.
  // Appending a low surrogate to a lone high surrogate can reduce JSON bytes.
  const boundary = (length: number) => {
    const previous = text.charCodeAt(length - 1),
      next = text.charCodeAt(length);
    return previous >= 0xd800 &&
      previous <= 0xdbff &&
      next >= 0xdc00 &&
      next <= 0xdfff
      ? length - 1
      : length;
  };
  const prefix = (length: number) =>
    mcpJsonResult({
      ...page,
      text: text.slice(0, length),
      nextOffset: page.offset + length,
    });
  // Full-page success was checked first. All remaining candidates have a next
  // page; no final nextOffset=null discontinuity occurs inside this search.
  let low = 0,
    high = text.length - 1,
    selected = 0;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2),
      length = boundary(middle);
    if (mcpResponseBytes(id, prefix(length)) <= REVIEW_ENVELOPE_BYTES) {
      selected = Math.max(selected, length);
      low = middle + 1;
    } else high = middle - 1;
  }
  if (!selected) throw oversized();
  return prefix(selected);
}
