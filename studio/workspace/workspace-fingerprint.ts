import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { open, readdir } from 'node:fs/promises';

export const WORKSPACE_FINGERPRINT_EXCLUDED = new Set([
  '.git',
  '.aigame',
  'node_modules',
  'dist',
  'out',
]);

/** Same byte/traversal protocol, but yields filesystem waits outside the commit lock. */
export async function workspaceFingerprintAsync(
  root: string,
  signal?: AbortSignal,
): Promise<string> {
  const entries: [string, string][] = [];
  const buffer = Buffer.allocUnsafe(64 * 1024);
  const walk = async (directory: string): Promise<void> => {
    signal?.throwIfAborted();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      signal?.throwIfAborted();
      if (entry.isDirectory() && WORKSPACE_FINGERPRINT_EXCLUDED.has(entry.name))
        continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
        continue;
      }
      const hash = createHash('sha256');
      const file = await open(path, 'r');
      try {
        for (;;) {
          signal?.throwIfAborted();
          const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
          if (!bytesRead) break;
          hash.update(buffer.subarray(0, bytesRead));
        }
      } finally {
        await file.close();
      }
      entries.push([
        relative(root, path).replaceAll('\\', '/'),
        hash.digest('hex'),
      ]);
    }
  };
  await walk(root);
  signal?.throwIfAborted();
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

export function workspaceFingerprint(root: string): string {
  // Preserve the exact traversal/hash protocol without retaining the whole project.
  const entries: [string, string][] = [];
  const buffer = Buffer.allocUnsafe(64 * 1024);
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory() && WORKSPACE_FINGERPRINT_EXCLUDED.has(entry.name))
        continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      const hash = createHash('sha256');
      const fd = openSync(path, 'r');
      try {
        for (;;) {
          const size = readSync(fd, buffer, 0, buffer.length, null);
          if (!size) break;
          hash.update(buffer.subarray(0, size));
        }
      } finally {
        closeSync(fd);
      }
      entries.push([
        relative(root, path).replaceAll('\\', '/'),
        hash.digest('hex'),
      ]);
    }
  };
  walk(root);
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}
