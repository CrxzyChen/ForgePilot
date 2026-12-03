/** The caller captures one client and target before awaiting. No current-tab
 * lookup is permitted between interruption and pausing the original Goal. */
export async function stopCapturedCodexGoal<T>(input: {
  threadId: string;
  turnId: string | null;
  interrupt: (threadId: string, turnId: string) => Promise<unknown>;
  assertConnection: () => void;
  pause: (threadId: string) => Promise<T>;
}): Promise<T> {
  if (input.turnId) {
    try {
      await input.interrupt(input.threadId, input.turnId);
    } catch (error) {
      if (
        !(
          error instanceof Error &&
          error.message.includes('no active turn to interrupt')
        )
      )
        throw error;
    }
  }
  input.assertConnection();
  return input.pause(input.threadId);
}
