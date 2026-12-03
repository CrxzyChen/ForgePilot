/** One mounted Workbench owns one runtime subscription and its close attempt. */
export function ownWorkbenchRuntimeSubscription(subscribe: () => () => void) {
  let active = true;
  let unsubscribe = subscribe();
  let closing: Promise<void> | undefined;
  return {
    dispose() {
      if (!active) return;
      active = false;
      unsubscribe();
    },
    closeProject(close: () => Promise<void>): Promise<void> {
      if (!active)
        return Promise.reject(Error('WORKBENCH_RUNTIME_OWNER_RETIRED'));
      if (closing) return closing;
      // Host lifetime abort precedes the close IPC response. Retire locally
      // before invoking it, rather than hiding an unsolicited host failure.
      unsubscribe();
      closing = Promise.resolve()
        .then(close)
        .catch((error: unknown) => {
          closing = undefined;
          if (active) unsubscribe = subscribe();
          throw error;
        });
      return closing;
    },
  };
}
