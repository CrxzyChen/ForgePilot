import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';
import { resolveWorkspacePath } from './project-path.ts';

/** Revalidate every model transaction dependency, including missing/dangling paths. */
export function assertModelTransactionPaths(
  root: string,
  paths: string[],
): void {
  assertSourceFilePaths(root, paths, 'MODEL_TRANSACTION_PATH_UNSAFE', '模型事务路径不安全');
}

/** Ordinary source I/O shares the existing physical path boundary. Missing
 * descendants are allowed only after every existing ancestor has been checked. */
export function assertWorkspaceFilePaths(root: string, paths: string[]): void {
  const canonicalPaths = paths.map(path => relative(
    resolve(root), resolveWorkspacePath(root, path, true),
  ).replaceAll('\\', '/'));
  assertSourceFilePaths(root, canonicalPaths, 'WORKSPACE_PATH_UNSAFE', '项目文件路径不安全');
}

function assertSourceFilePaths(root: string, paths: string[], code: string, message: string): void {
  const rootReal = realpathSync(root);
  for (const path of paths) {
    const reject = () => {
      throw new ProjectError(
        code,
        `${message}：${path}`,
      );
    };
    if (
      !path ||
      isAbsolute(path) ||
      /[\\:]/u.test(path) ||
      path
        .split('/')
        .some(
          (segment) =>
            !segment ||
            segment === '.' ||
            segment === '..' ||
            /[. ]$/u.test(segment),
        )
    )
      reject();
    for (let index = 0; index < path.length; index++)
      if (path.charCodeAt(index) < 32) reject();
    let target = rootReal;
    for (const segment of path.split('/')) {
      target = join(target, segment);
      let stat;
      try {
        stat = lstatSync(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') break;
        throw error;
      }
      if (stat.isSymbolicLink()) reject();
      const inside = relative(rootReal, realpathSync(target));
      if (
        inside === '..' ||
        inside.startsWith('../') ||
        inside.startsWith('..\\') ||
        isAbsolute(inside)
      )
        reject();
    }
  }
}
