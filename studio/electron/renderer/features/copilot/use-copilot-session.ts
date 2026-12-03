import { useEffect, useState, useSyncExternalStore } from 'react';
import { CopilotSession } from './copilot-session.ts';

export function useCopilotSession(projectRoot: string) {
  const [session] = useState(
    () => new CopilotSession(projectRoot, window.aiGameStudio.codex),
  );
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => session.connect(), [session]);
  return { session, ...snapshot };
}
