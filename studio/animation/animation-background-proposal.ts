import { ANIMATION_SCENE_COMMAND_SCHEMAS } from './animation-scene-schemas.ts';

/** Shared routing only; mutation admission remains in StudioChangeSetService. */
export function isAnimationBackgroundProposal(input: {
  operations?: { command: string; input?: Record<string, unknown> }[];
}) {
  return (
    Array.isArray(input.operations) &&
    input.operations.length > 0 &&
    input.operations.every(
      (op) =>
        op.command.startsWith('animation.') ||
        Object.hasOwn(ANIMATION_SCENE_COMMAND_SCHEMAS, op.command) ||
        (['project.file.write', 'project.file.create'].includes(op.command) &&
          typeof op.input?.path === 'string' &&
          /^animations\/.+\.animation\.json$/.test(op.input.path)),
    )
  );
}
