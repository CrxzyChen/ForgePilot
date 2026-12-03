export type EditorBuffer = {
  materialHistory?: import('../../material-draft-history.ts').MaterialDraftHistory;
  source: string;
  savedSource: string;
  baseHash: string;
  externalConflict?: boolean;
  externalSource?: string;
  externalHash?: string;
};

export function sameEditorRevision(
  latest: EditorBuffer | undefined,
  expected: EditorBuffer,
): boolean {
  return (
    !!latest &&
    latest.source === expected.source &&
    latest.savedSource === expected.savedSource &&
    latest.baseHash === expected.baseHash
  );
}

/** A delayed watcher read may diagnose a conflict, but cannot roll back a newer baseline. */
export function reconcileEditorExternalRead(
  latest: EditorBuffer | undefined,
  observed: EditorBuffer,
  disk: { source: string; hash: string },
): EditorBuffer | undefined {
  if (
    !latest ||
    latest.baseHash !== observed.baseHash ||
    latest.savedSource !== observed.savedSource ||
    latest.baseHash === disk.hash
  )
    return latest;
  if (latest.source === latest.savedSource)
    return {
      source: disk.source,
      savedSource: disk.source,
      baseHash: disk.hash,
    };
  return {
    ...latest,
    externalConflict: true,
    externalSource: disk.source,
    externalHash: disk.hash,
  };
}

/** A save acknowledges its submitted bytes, never replaces newer editor text. */
export function acknowledgeEditorSave(
  latest: EditorBuffer | undefined,
  submitted: EditorBuffer,
  saved: { source: string; hash: string },
): EditorBuffer | undefined {
  if (!latest) return latest; // A closed document must not be resurrected.
  if (
    latest.baseHash !== submitted.baseHash ||
    latest.savedSource !== submitted.savedSource
  )
    return latest; // Reload/watcher/another save already owns the newer baseline.
  if (saved.source !== submitted.source)
    return {
      ...latest,
      externalConflict: true,
      externalSource: saved.source,
      externalHash: saved.hash,
    };
  return {
    source: latest.source,
    ...(latest.materialHistory
      ? { materialHistory: latest.materialHistory }
      : {}),
    savedSource: submitted.source,
    baseHash: saved.hash,
  };
}
