import { useEffect, useState, useSyncExternalStore } from 'react';
import { DocumentSession, type DocumentTab } from './document-session.ts';

export function useDocumentSession(initialDocuments: DocumentTab[]) {
  const [session] = useState(() => new DocumentSession(initialDocuments));
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  useEffect(() => session.connect(), [session]);
  return { session, ...snapshot };
}
