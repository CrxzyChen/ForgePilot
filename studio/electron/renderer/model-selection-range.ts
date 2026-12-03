/** Visible semantic IDs define order; the target remains the active (last) item. */
export function modelSelectionRange(
  visible: readonly string[],
  anchor: string,
  target: string,
  existing: readonly string[] = [],
): string[] {
  const end = visible.indexOf(target);
  if (end < 0) return [];
  const start = Math.max(
    0,
    visible.indexOf(anchor) < 0 ? end : visible.indexOf(anchor),
  );
  const ids = [
    ...new Set([
      ...existing,
      ...visible.slice(Math.min(start, end), Math.max(start, end) + 1),
    ]),
  ];
  return [...ids.filter((id) => id !== target), target];
}
