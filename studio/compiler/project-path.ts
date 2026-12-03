import { isAbsolute, resolve, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
export function resolveWorkspacePath(
  root: string,
  relativePath: string,
  allowLocal = false,
): string {
  if (
    !relativePath ||
    isAbsolute(relativePath) ||
    relativePath.includes('\\') ||
    relativePath.split('/').includes('..') ||
    (!allowLocal && relativePath.startsWith('.aigame/'))
  ) {
    throw new ProjectError(
      'WORKSPACE_PATH_INVALID',
      `路径不在可编辑项目空间：${relativePath}`,
    );
  }
  const path = resolve(root, relativePath);
  const fromRoot = relative(root, path);
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new ProjectError('WORKSPACE_PATH_ESCAPE', '路径逃逸项目目录。');
  }
  return path;
}
