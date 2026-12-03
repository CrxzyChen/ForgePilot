export type BoundTrial = {
  environment: { status: string };
  samples: Array<{ tick: number; nativeMs: number }>;
  warmupTicks: number;
  warmupElapsedMs: number;
  sampleElapsedMs: number;
};
const percentile = (values: number[], p: number) =>
  [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]!;

/** One-sided inference for a separately reviewed single-thread execution path.
 * Never labels wall duration as measured CPU time, or an excessive bound as CPU failure. */
export function assessNativeCpuUpperBound(
  trials: BoundTrial[],
  method: {
    reviewedSourceMatches: boolean;
    hardwareMatches: boolean;
    clockFrequency: number;
  },
) {
  const budgetMs = 4;
  if (
    !method.reviewedSourceMatches ||
    !method.hardwareMatches ||
    !Number.isFinite(method.clockFrequency) ||
    method.clockFrequency < 1_000_000 ||
    trials.length !== 3 ||
    trials.some(
      (t) =>
        !Number.isSafeInteger(t.warmupTicks) ||
        t.warmupTicks < 1 ||
        !Number.isFinite(t.warmupElapsedMs) ||
        t.warmupElapsedMs < 10_000 ||
        !Number.isFinite(t.sampleElapsedMs) ||
        t.sampleElapsedMs < 60_000 ||
        !t.samples.length ||
        t.samples.some(
          (s, i) =>
            s.tick !== t.warmupTicks + i ||
            !Number.isFinite(s.nativeMs) ||
            s.nativeMs <= 0,
        ),
    )
  )
    return { status: 'INVALID_METHOD', budgetMs } as const;
  const allowanceMs = 2_000 / method.clockFrequency + 0.001;
  const rows = trials.map((t) => ({
    samples: t.samples.length,
    elapsedMedianMs: percentile(
      t.samples.map((s) => s.nativeMs),
      0.5,
    ),
    cpuP95UpperBoundMs: percentile(
      t.samples.map((s) => s.nativeMs + allowanceMs),
      0.95,
    ),
  }));
  const medians = rows.map((r) => r.elapsedMedianMs);
  const medianSpread =
    (Math.max(...medians) - Math.min(...medians)) / percentile(medians, 0.5);
  const status =
    trials.some((t) => t.environment.status !== 'PASS') || medianSpread > 0.1
      ? 'INVALID_ENVIRONMENT'
      : rows.every((r) => r.cpuP95UpperBoundMs <= budgetMs)
        ? 'BOUND_SATISFIED'
        : 'INCONCLUSIVE';
  return {
    status,
    budgetMs,
    allowanceMs,
    medianSpread,
    trials: rows,
    cpuTimeMeasured: false,
    scope:
      'Calling-thread synchronous simulation only; no render, IPC, GPU or whole-frame qualification',
  };
}
