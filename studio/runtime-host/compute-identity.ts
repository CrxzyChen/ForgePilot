import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
export function computeProjectId(projectRoot: string): string {
  const path = resolve(projectRoot);
  return `project:${createHash('sha256')
    .update(process.platform === 'win32' ? path.toLowerCase() : path)
    .digest('hex')}`;
}
