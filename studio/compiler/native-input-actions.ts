import type { NativeOpenCommand } from '../contracts/compiled-project.ts';
import { ProjectError } from '../contracts/project.ts';

export function nativeInputActions(
  value: unknown,
): NativeOpenCommand['input_actions'] {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProjectError('NATIVE_PROJECT_INVALID', 'Expected an object.');
  const entries = Object.entries(value);
  if (
    entries.length > 256 ||
    entries.some(
      ([id, kind]) =>
        id.length > 256 ||
        !/^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(id) ||
        !['boolean', 'number', 'vec2', 'vec3'].includes(kind),
    )
  )
    throw new ProjectError(
      'NATIVE_INPUT_DECLARATION',
      'Invalid input action declarations.',
    );
  return value as NativeOpenCommand['input_actions'];
}
