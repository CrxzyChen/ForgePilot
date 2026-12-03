import { isAbsolute } from 'node:path';
import { ANIMATION_BACKGROUND_COMMANDS } from './animation-background-commands.ts';
import { ProjectError } from '../contracts/project.ts';
import type { AnimationQueryInput } from './animation-query-worker.ts';
export function parseAnimationTaskInput(value: unknown): AnimationQueryInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ProjectError(
      'ANIMATION_QUERY_INVALID',
      'Invalid animation query identity.',
    );
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) =>
        !['kind', 'requestId', 'projectRoot', 'command', 'input'].includes(key),
    ) ||
    input.kind !== 'animation-query' ||
    typeof input.requestId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(input.requestId) ||
    typeof input.projectRoot !== 'string' ||
    !isAbsolute(input.projectRoot) ||
    typeof input.command !== 'string' ||
    !(ANIMATION_BACKGROUND_COMMANDS as readonly string[]).includes(
      input.command,
    ) ||
    !input.input ||
    typeof input.input !== 'object' ||
    Array.isArray(input.input)
  )
    throw new ProjectError(
      'ANIMATION_QUERY_INVALID',
      'Invalid animation query identity.',
    );
  return input as unknown as AnimationQueryInput;
}
