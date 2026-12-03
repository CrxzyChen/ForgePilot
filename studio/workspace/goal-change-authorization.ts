import type { StudioChangeSet } from '../contracts/commands/changesets.ts';
import { randomUUID } from 'node:crypto';

export type GoalChangeContext = {
  projectRoot: string;
  threadId: string;
  goalCreatedAt: number;
  active: boolean;
};
export type GoalChangeGrant = GoalChangeContext & {
  id: string;
};

/** Host-owned, session-only authority. Never loaded from project/agent files. */
export class GoalChangeAuthorization {
  #grant: GoalChangeGrant | null = null;

  grant(context: GoalChangeContext): GoalChangeGrant {
    if (!context.active || !context.projectRoot || !context.threadId)
      throw new Error('只有当前活动 Goal 可以获得开发授权。');
    this.#grant = {
      ...context,
      id: `goal-authorization:${randomUUID()}`,
    };
    return { ...this.#grant };
  }

  revoke(): GoalChangeGrant | null {
    const previous = this.#grant;
    this.#grant = null;
    return previous;
  }

  current(context: GoalChangeContext | null): GoalChangeGrant | null {
    const grant = this.#grant;
    if (
      !grant ||
      !context ||
      !context.active ||
      context.projectRoot !== grant.projectRoot ||
      context.threadId !== grant.threadId ||
      context.goalCreatedAt !== grant.goalCreatedAt
    ) {
      this.#grant = null;
      return null;
    }
    return { ...grant };
  }

  authorize(
    context: GoalChangeContext | null,
    change: StudioChangeSet,
  ): GoalChangeGrant | null {
    const grant = this.current(context);
    return grant && isProjectContentChange(change) ? grant : null;
  }
}

export function isProjectContentChange(change: StudioChangeSet): boolean {
  if (!change.files.length || !change.operations.length) return false;
  if (
    change.files.some(({ path }) => path === 'project.aigame.json') &&
    change.operations.some(({ command }) => command.startsWith('project.file.'))
  )
    return false;
  // Positive scope: authored game content only, not project instructions,
  // credentials, provider settings, dependencies, executable tools or publication.
  if (
    !change.operations.every(({ command }) =>
      /^(model\.(create|edit|resource\.(publish|bind))|material\.(create|edit)|scene\.[a-z_.]+|project\.file\.(write|create)|input\.define_action|collision\.define_rule|capability\.set)$/.test(
        command,
      ),
    )
  )
    return false;
  if (
    !change.files.every(({ path, afterHash }) => {
      if (
        !afterHash ||
        path.includes('\\') ||
        path.includes(':') ||
        path
          .split('/')
          .some(
            (part) =>
              !part || part === '.' || part === '..' || part.startsWith('.'),
          )
      )
        return false;
      return (
        path === 'project.aigame.json' ||
        // Declarative game-component fields, validated by parseProjectComponents
        // during proposal/apply; not a host permission or provider configuration.
        path === 'capabilities/components.json' ||
        /^(models|scenes|scripts|assets|input|collision|tests)\/[A-Za-z0-9_ /.-]+\.(json|ts|png|jpg|jpeg|webp|glb|bin|wav|ogg|mp3)$/.test(
          path,
        )
      );
    })
  )
    return false;
  return true;
}
