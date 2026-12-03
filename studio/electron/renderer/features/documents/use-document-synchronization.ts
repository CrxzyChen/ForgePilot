import { useEffect, useRef } from 'react';
import type { DocumentSession } from './document-session.ts';
import { DocumentSynchronization, type DocumentSynchronizationPorts } from './document-synchronization.ts';

type Ports<T> = Pick<
  DocumentSynchronizationPorts<T>,
  | 'snapshot'
  | 'publishSnapshot'
  | 'readText'
  | 'saveAll'
  | 'onError'
  | 'onExternalChange'
>;

export function useDocumentSynchronization<T>(
  session: DocumentSession,
  autosave: unknown,
  ports: Ports<T>,
) {
  const latest = useRef(ports);
  useEffect(() => {
    latest.current = ports;
  }, [ports]);
  useEffect(() => {
    const synchronization = new DocumentSynchronization(
      session,
      autosave === 'focus' || autosave === 'delay' ? autosave : 'off',
      {
        snapshot: () => latest.current.snapshot(),
        publishSnapshot: (value) => latest.current.publishSnapshot(value),
        readText: (path) => latest.current.readText(path),
        saveAll: () => latest.current.saveAll(),
        onError: (error) => latest.current.onError(error),
        onExternalChange: (listener) =>
          latest.current.onExternalChange(listener),
        onBlur: (listener) => {
          window.addEventListener('blur', listener);
          return () => window.removeEventListener('blur', listener);
        },
        setTimer: (callback, delay) => window.setTimeout(callback, delay),
        clearTimer: (timer) => window.clearTimeout(timer),
      },
    );
    return () => synchronization.dispose();
  }, [session, autosave]);
}
