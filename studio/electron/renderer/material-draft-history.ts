import type { EditorBuffer } from './features/documents/index.ts';

export type MaterialDraftHistory = {
  current: string;
  past: string[];
  future: string[];
  truncated: boolean;
};
const MAX_ENTRIES = 64;
const MAX_BYTES = 16 * 1024 * 1024;
export function materialHistoryAvailable(buffer: EditorBuffer) {
  const history = buffer.materialHistory;
  const valid = !buffer.externalConflict && history?.current === buffer.source;
  return {
    undo: !!(valid && history.past.length),
    redo: !!(valid && history.future.length),
  };
}
export function editMaterialDraft(
  buffer: EditorBuffer,
  source: string,
): EditorBuffer {
  if (buffer.externalConflict || source === buffer.source) return buffer;
  const history =
    buffer.materialHistory?.current === buffer.source
      ? buffer.materialHistory
      : undefined;
  const past = [...(history?.past ?? []), buffer.source];
  let bytes =
    2 *
    (source.length + past.reduce((total, value) => total + value.length, 0));
  let truncated = history?.truncated ?? false;
  while (past.length && (past.length > MAX_ENTRIES || bytes > MAX_BYTES)) {
    bytes -= past.shift()!.length * 2;
    truncated = true;
  }
  return {
    ...buffer,
    source,
    materialHistory: { current: source, past, future: [], truncated },
  };
}
export function replayMaterialDraft(
  buffer: EditorBuffer,
  direction: 'undo' | 'redo',
): EditorBuffer {
  if (!materialHistoryAvailable(buffer)[direction]) return buffer;
  const history = buffer.materialHistory!;
  const from = direction === 'undo' ? history.past : history.future;
  const source = from.at(-1)!;
  return {
    ...buffer,
    source,
    materialHistory: {
      current: source,
      past:
        direction === 'undo'
          ? history.past.slice(0, -1)
          : [...history.past, buffer.source],
      future:
        direction === 'redo'
          ? history.future.slice(0, -1)
          : [...history.future, buffer.source],
      truncated: history.truncated,
    },
  };
}
