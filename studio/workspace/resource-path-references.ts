import { ProjectError } from '../contracts/project.ts';
import { formatAuthoringJson } from './authoring-json.ts';

type Reference = {
  path: string;
  start: number;
  end: number;
  delimiter?: string;
};

/** Keep offsets in the original text so repairing one reference preserves
 * formatting, property names and neighboring files with a common prefix. */
export function* resourcePathReferences(
  file: string,
  source: string,
): Iterable<Reference> {
  // This installed declaration describes optional project files in its docs.
  if (file === 'scripts/game-sdk.d.ts') return;
  if (file.endsWith('.json')) {
    for (const match of source.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"(\s*:)?/gu)) {
      if (match[1] || (!match[0].includes('/') && !match[0].includes('\\u')))
        continue;
      let path = match[0].slice(1, -1);
      if (path.includes('\\')) {
        try {
          path = JSON.parse(match[0]) as string;
        } catch {
          continue;
        }
      }
      yield { path, start: match.index, end: match.index + match[0].length };
    }
    return;
  }
  // Outside JSON, match a complete quoted path, Markdown link target or
  // standalone project-relative token. Include spaces inside quoted paths.
  const paths =
    /(["'`])((?:assets|prefabs|scenes|scripts)\/(?:(?!\1)[^\r\n])*?)\1|\(((?:assets|prefabs|scenes|scripts)\/[^()\r\n]+)\)|(?<![\p{L}\p{N}_./+%-])((?:assets|prefabs|scenes|scripts)\/[\p{L}\p{N}_./+%-]+)/gu;
  for (const match of source.matchAll(paths)) {
    const path = match[2] ?? match[3] ?? match[4]!;
    const start = match.index + (match[4] ? 0 : 1);
    yield {
      path,
      start,
      end: start + path.length,
      delimiter: match[1] ?? (match[3] ? '(' : ''),
    };
  }
}

export function repairResourcePath(
  file: string,
  source: string,
  missing: string,
  replacement: string,
): string {
  if (!source.includes(missing) && !source.includes('\\')) return source;
  let result = '',
    offset = 0;
  for (const ref of resourcePathReferences(file, source)) {
    if (ref.path !== missing) continue;
    const delimiter = ref.delimiter;
    if (delimiter !== undefined) {
      // Preserve the original literal/link syntax. An unrepresentable target
      // must fail preparation before any of the proposed files are written.
      const unsafe =
        delimiter === ''
          ? /[^\p{L}\p{N}_./+%-]/u.test(replacement)
          : delimiter === '('
            ? /[()]/u.test(replacement)
            : replacement.includes(delimiter) ||
              (delimiter === '`' && replacement.includes('${'));
      if (unsafe)
        throw new ProjectError(
          'RESOURCE_REFERENCE_REPLACEMENT_INVALID',
          `替换路径需要在 ${file} 中显式转义，请选择其他文件名或手动编辑引用。`,
        );
    }
    result +=
      source.slice(offset, ref.start) +
      (delimiter === undefined ? JSON.stringify(replacement) : replacement);
    offset = ref.end;
  }
  return offset ? result + source.slice(offset) : source;
}

/** A catalog's addressed file must be a regular file, even if an older editor
 * persisted a directory here. The same string in a script or README may be a
 * legitimate directory and must not be rewritten by that repair. */
export function registeredResourcePaths(file: string, source: string, selectedCatalog = false) {
  const authoring = file === 'assets/asset-manifest.json';
  if (
    !authoring &&
    ((!selectedCatalog && !file.endsWith('.json')) ||
      !/"version"\s*:\s*"native-resource-catalog\//u.test(source))
  )
    return;
  const doc = JSON.parse(source);
  if (
    !authoring &&
    !(
      typeof doc?.version === 'string' &&
      /^native-resource-catalog\/[1-5]$/u.test(doc.version)
    )
  )
    return;
  const field = authoring ? 'path' : 'projectPath';
  const rows: unknown = authoring ? doc.assets : doc.resources;
  if (!Array.isArray(rows)) return;
  const entries = rows.filter(
    (row): row is Record<string, string> => typeof row?.[field] === 'string',
  );
  return {
    paths: entries.map((row) => row[field]!),
    repair(missing: string, replacement: string) {
      const matches = entries.filter((row) => row[field] === missing);
      if (!matches.length) return source;
      for (const row of matches) row[field] = replacement;
      return formatAuthoringJson(doc, source);
    },
  };
}
