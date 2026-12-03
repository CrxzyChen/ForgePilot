import { AnimationSourceError } from '../contracts/animation-source.ts';

export function assertAnimationSourcePath(path: string): void {
  let hasControl = false;
  for (let index = 0; index < path.length; index++)
    if (path.charCodeAt(index) < 32) hasControl = true;
  if (
    !/^animations\/.+\.animation\.json$/.test(path) ||
    path.length > 512 ||
    /[\\:]/.test(path) ||
    hasControl ||
    path
      .split('/')
      .some(
        (part) =>
          !part ||
          part === '.' ||
          part === '..' ||
          part.endsWith('.') ||
          part.endsWith(' '),
      )
  )
    throw new AnimationSourceError([
      {
        code: 'ANIMATION_PATH',
        path: '/path',
        message:
          'Expected a project-owned animations/*.animation.json path without traversal.',
      },
    ]);
}
