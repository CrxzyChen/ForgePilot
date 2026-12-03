/** Keep a recoverable file in one directory. Escape the separator even when it
 * occurs in a real filename so binary review retains the exact source format. */
export function projectTrashPath(sourcePath: string, entryId: string): string {
  const name = sourcePath.replaceAll('%', '%25').replaceAll('~', '%7E').replaceAll('/', '~');
  return `.aigame/trash/${entryId}-${name}.trash`;
}

/** A format hint for decoders working on reviewed bytes, never an I/O path. */
export function reviewedSourcePath(path: string): string {
  const match = /^\.aigame\/trash\/[0-9a-f]{32}-([^/]+)\.trash$/u.exec(path);
  return match ? match[1]!.replaceAll('~', '/').replaceAll('%7E', '~').replaceAll('%25', '%') : path;
}
