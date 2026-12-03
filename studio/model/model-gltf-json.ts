/** Bounded UTF-8 JSON shared by GLB and external glTF; performs no IO. */
export function readStaticGltfJson(
  data: Uint8Array,
  fail: (message: string) => never,
): Record<string, unknown> {
  if (!data.length || data.length > 16 * 1024 * 1024)
    fail('Empty or oversized model JSON.');
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf)
    fail('JSON must not contain a UTF-8 BOM.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return fail('JSON is not valid UTF-8.');
  }
  let depth = 0,
    quoted = false,
    escaped = false;
  for (const ch of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === '{' || ch === '[') {
      if (++depth > 128) fail('JSON nesting exceeds budget.');
    } else if (ch === '}' || ch === ']') depth--;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('Malformed GLB JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    fail('GLB JSON root must be an object.');
  return parsed as Record<string, unknown>;
}
