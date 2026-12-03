import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { ModelDocumentError } from '../contracts/model-error.ts';
import { MODEL_SOURCE_SAFETY_BYTES } from './model-recipe.ts';
function fail(code: string, path: string, message: string): never {
  throw new ModelDocumentError(code, path, message);
}
/** Bounded, link-rejecting resource read. The owner supplies its canonical project root. */
export function readModelResourceBytes(
  root: string,
  path: string,
  maximumBytes = path.startsWith('models/') && path.endsWith('.model.json')
    ? MODEL_SOURCE_SAFETY_BYTES : 32 * 1024 * 1024,
): Buffer | null {
  if (
    !path ||
    path.includes('\\') ||
    path.includes(':') ||
    path.startsWith('/') ||
    path
      .split('/')
      .some((segment) => !segment || segment === '.' || segment === '..')
  )
    fail('MODEL_RESOURCE_PATH', path, 'Expected a safe project-relative path.');
  let target = root;
  for (const segment of path.split('/')) {
    target = join(target, segment);
    if (!existsSync(target)) {
      // lstat still catches broken links, which existsSync follows.
      try {
        if (lstatSync(target).isSymbolicLink())
          fail('MODEL_RESOURCE_PATH', path, 'Links are not allowed.');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      continue;
    }
    if (lstatSync(target).isSymbolicLink())
      fail('MODEL_RESOURCE_PATH', path, 'Links are not allowed.');
    const inside = relative(root, realpathSync(target));
    if (
      inside.startsWith('..') ||
      resolve(root, inside) !== realpathSync(target)
    )
      fail('MODEL_RESOURCE_PATH', path, 'Resource path escaped project.');
  }
  if (!existsSync(target)) return null;
  const stat = lstatSync(target);
  if (!stat.isFile() || stat.size > maximumBytes)
    fail(
      'MODEL_RESOURCE_BUDGET',
      path,
      'Resource metadata/artifact must be a bounded regular file.',
    );
  return readFileSync(target);
}
