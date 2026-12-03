import { isMcpMediaTool } from './mcp-media-admission.ts';

/** Only call after admitMcpToolEnvelope. Canonical Base64 is already admitted:
 * it needs no escaping. Capture all metadata before submitting any wire bytes;
 * keep the original Base64 strings, never a serialized full-image copy. */
export function prepareAdmittedMcpMediaFrame(
  name: string,
  response: { jsonrpc: string; id?: string | number | null; result: unknown },
): { bytes: number; chunks: Iterable<Uint8Array> } | undefined {
  if (!isMcpMediaTool(name)) return undefined;
  const result = response.result as Record<string, unknown>;
  const parts: string[] = [JSON.stringify({ jsonrpc: response.jsonrpc, id: response.id }).slice(0, -1), ',"result":'];
  const object = (value: Record<string, unknown>, special: (key: string, value: unknown) => boolean) => {
    parts.push('{');
    let comma = false;
    for (const key of Object.keys(value)) {
      const item = value[key];
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      if (comma) parts.push(',');
      comma = true;
      parts.push(JSON.stringify(key), ':');
      if (!special(key, item)) parts.push(JSON.stringify(item));
    }
    parts.push('}');
  };
  object(result, (key, value) => {
    if (key !== 'content') return false;
    parts.push('[');
    const content = value as Record<string, unknown>[];
    for (let index = 0; index < content.length; index++) {
      const item = content[index];
      if (index) parts.push(',');
      if (item === undefined) parts.push('null'); // JSON preserves sparse array slots.
      else if (item.type !== 'image') parts.push(JSON.stringify(item));
      else object(item, (field, data) => {
        if (field !== 'data') return false;
        parts.push('"', data as string, '"');
        return true;
      });
    }
    parts.push(']');
    return true;
  });
  parts.push('}\n');
  const bytes = parts.reduce((total, part) => total + Buffer.byteLength(part), 0);
  return { bytes, chunks: (function* () {
    for (const part of parts) {
      for (let start = 0; start < part.length;) {
        // <=16K UTF-16 units is <=48KiB UTF-8. Do not bisect a surrogate pair.
        let end = Math.min(start + 16384, part.length);
        if (end < part.length && part.charCodeAt(end - 1) >= 0xd800 && part.charCodeAt(end - 1) <= 0xdbff &&
          part.charCodeAt(end) >= 0xdc00 && part.charCodeAt(end) <= 0xdfff) end--;
        yield Buffer.from(part.slice(start, end));
        start = end;
      }
    }
  })() };
}
