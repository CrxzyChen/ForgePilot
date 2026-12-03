import { ProjectError } from '../contracts/project.ts';

/** Rendering can succeed before the separately serialized completion audit. */
export async function linkRuntimeObservation(
  observation: { observationId?: string; sessionId?: string },
  link: (kind: 'runtimeSessions' | 'observations', id: string) => void,
): Promise<void> {
  // Retry only lock acquisition failures. Keep the captured Goal/step callback;
  // never render again or resolve a newer Goal while waiting for the lock.
  const linkWithRetry = async (
    kind: 'runtimeSessions' | 'observations',
    id: string,
  ) => {
    for (let attempt = 0; ; attempt++) {
      try {
        link(kind, id);
        return;
      } catch (error) {
        if (
          !(error instanceof ProjectError) ||
          error.code !== 'WORKSPACE_WRITE_BUSY' ||
          attempt >= 2
        )
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  };
  try {
    if (observation.sessionId)
      await linkWithRetry('runtimeSessions', observation.sessionId);
    if (observation.observationId)
      await linkWithRetry('observations', observation.observationId);
  } catch (error) {
    if (!(error instanceof ProjectError) || !observation.observationId)
      throw error;
    throw new ProjectError(error.code, error.message, {
      causeDetails: error.details,
      stage: 'completion-link',
      observationId: observation.observationId,
      sessionId: observation.sessionId,
      observationPersisted: true,
      completionLinkConfirmed: false,
      recovery: {
        tool: 'runtime.read_observation',
        arguments: { observationId: observation.observationId },
        note: 'Read the persisted evidence without rerendering. Completion association remains unconfirmed; this is not a successful audit receipt.',
      },
    });
  }
}
