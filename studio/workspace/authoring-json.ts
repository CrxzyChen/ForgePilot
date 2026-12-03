/** Shared source formatting for Scene/Prefab and their addressed runtime metadata. */
export function formatAuthoringJson(value: unknown, source?: string): string {
  if (source === undefined) return `${JSON.stringify(value, null, 2)}\n`;
  const indent = source.match(/(?:\r\n|\n|\r)([ \t]+)(?=\S)/u)?.[1];
  const newline = source.match(/\r\n|\n|\r/u)?.[0] ?? '\n';
  const prefix = source.match(/^[ \t\r\n]*/u)![0];
  const suffix = source.match(/[ \t\r\n]*$/u)![0];
  return `${prefix}${JSON.stringify(value, null, indent).replace(/\n/gu, newline)}${suffix}`;
}
