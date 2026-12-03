/** Codex plans currently carry titles, not stable step IDs. Match only when
 * identity is unambiguous; never transfer evidence merely by array position. */
export function matchCompletionPlanSteps<T extends { title: string }>(
  previous: readonly T[],
  titles: readonly string[],
): Array<T | undefined> {
  if (
    previous.length === titles.length &&
    previous.every((step, index) => step.title === titles[index])
  )
    return [...previous];
  const count = (values: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return counts;
  };
  const oldCounts = count(previous.map((step) => step.title));
  const newCounts = count(titles);
  const byTitle = new Map(previous.map((step) => [step.title, step]));
  return titles.map((title) =>
    oldCounts.get(title) === 1 && newCounts.get(title) === 1
      ? byTitle.get(title)
      : undefined,
  );
}
