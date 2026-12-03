import { useEffect, useState, useSyncExternalStore } from 'react';
import { SettingsSession } from './settings-session.ts';

export function useSettingsSession() {
  const [session] = useState(
    () => new SettingsSession(window.aiGameStudio.settings),
  );
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => session.connect(), [session]);
  return { session, ...snapshot };
}
