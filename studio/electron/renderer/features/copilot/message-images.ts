export type MessagePart =
  | { kind: 'text'; text: string }
  | { kind: 'image'; label: string; target: string };

export function messagePlan(text: string): {
  text: string;
  steps: { status: string; text: string }[];
} {
  const steps: { status: string; text: string }[] = [];
  const clean = text.replace(
    /```[\s\S]*?(?:```|$)|(?:^|\n)[ \t]*STUDIO_PLAN[ \t]*:?[ \t]*\r?\n((?:[ \t]*[-*][ \t]+\[(?:completed|in_progress|pending)\][^\r\n]*(?:\r?\n|$))+)/g,
    (block, rows: string | undefined) => {
      if (rows === undefined) return block;
      for (const row of rows.matchAll(
        /[-*]\s+\[(completed|in_progress|pending)\]\s*(.*)/g,
      ))
        steps.push({ status: row[1]!, text: row[2]! });
      return '\n';
    },
  );
  return { text: clean, steps };
}

/** Recognize image references, leaving code examples and other Markdown intact. */
export function messageImages(text: string): MessagePart[] {
  const parts: MessagePart[] = [];
  const tokens = /```[\s\S]*?(?:```|$)|`[^`\n]*`|!?\[([^\]\n]*)\]\(/g;
  let cursor = 0;
  let count = 0;
  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    if (match[1] === undefined || count >= 32) continue;
    let end = tokens.lastIndex;
    let depth = 1;
    for (; end < text.length && depth; end++) {
      if (text[end] === '(') depth++;
      if (text[end] === ')') depth--;
    }
    if (depth) continue;
    const raw = text.slice(tokens.lastIndex, end - 1).trim();
    const target =
      raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
    if (!/\.(png|jpe?g|webp|gif|bmp)(?:[?#].*)?$/i.test(target)) continue;
    if (match.index > cursor)
      parts.push({ kind: 'text', text: text.slice(cursor, match.index) });
    parts.push({ kind: 'image', label: match[1] || '图片', target });
    cursor = end;
    tokens.lastIndex = end;
    count++;
  }
  if (cursor < text.length)
    parts.push({ kind: 'text', text: text.slice(cursor) });
  return parts;
}

export function projectImagePath(target: string, root: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent(target).replaceAll('\\', '/');
  } catch {
    return null;
  }
  const base = root.replaceAll('\\', '/').replace(/\/$/, '');
  const windows = /^[a-z]:\//i.test(base);
  const starts = windows
    ? path.toLowerCase().startsWith(base.toLowerCase() + '/')
    : path.startsWith(base + '/');
  if (starts) path = path.slice(base.length + 1);
  else if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(path)) return null;
  while (path.startsWith('./')) path = path.slice(2);
  if (
    !path ||
    path.split('/').some((p) => p === '..' || p === '') ||
    /[?#]/.test(path) ||
    path.includes('\0')
  )
    return null;
  return path;
}
