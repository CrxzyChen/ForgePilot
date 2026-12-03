export type EnvironmentSample = {
  logicalProcessors: number;
  elapsedMs: number;
  acLineStatus: number;
  idleTicks: string;
  kernelTicks: string;
  userTicks: string;
  samplerPid: number;
  processes: Array<{ pid: number; startTicks: string; cpuTicks: string }>;
};
const ticks = (value: string) => {
  if (typeof value !== 'string' || !/^\d+$/.test(value))
    throw Error('Invalid counter');
  return BigInt(value);
};
/** Interval aggregate only. Never label these deltas as individual Tick CPU time. */
export function assessEnvironment(
  before: EnvironmentSample,
  after: EnvironmentSample,
  requiredPids: number[],
  maxUnattributedPercent = 10,
) {
  if (
    !Number.isFinite(maxUnattributedPercent) ||
    maxUnattributedPercent < 0 ||
    maxUnattributedPercent > 100
  )
    throw Error('Invalid CPU threshold');
  for (const row of [before, after]) {
    if (
      !Number.isSafeInteger(row.logicalProcessors) ||
      row.logicalProcessors < 1 ||
      row.logicalProcessors > 64 ||
      !Number.isFinite(row.elapsedMs) ||
      row.elapsedMs < 0
    )
      throw Error('Invalid environment sample');
    if (
      !Array.isArray(row.processes) ||
      new Set(row.processes.map((p) => p.pid)).size !== row.processes.length
    )
      throw Error('Invalid process set');
  }
  if (
    before.logicalProcessors !== after.logicalProcessors ||
    after.elapsedMs <= before.elapsedMs ||
    before.samplerPid !== after.samplerPid
  )
    throw Error('Changed environment identity');
  const delta = (a: string, b: string) => {
    const d = ticks(b) - ticks(a);
    if (d < BigInt(0)) throw Error('Counter regressed');
    return d;
  };
  const total =
    delta(before.kernelTicks, after.kernelTicks) +
    delta(before.userTicks, after.userTicks);
  const idle = delta(before.idleTicks, after.idleTicks);
  if (total <= BigInt(0) || idle > total) throw Error('Invalid system delta');
  const expected = new Set([...requiredPids, before.samplerPid]);
  if (
    !expected.size ||
    [...expected].some((p) => !Number.isSafeInteger(p) || p <= 0)
  )
    throw Error('Invalid process IDs');
  let tracked = BigInt(0);
  for (const pid of expected) {
    const a = before.processes.find((p) => p.pid === pid),
      b = after.processes.find((p) => p.pid === pid);
    if (!a || !b || a.startTicks !== b.startTicks)
      throw Error('Missing or reused process ID');
    ticks(a.startTicks);
    tracked += delta(a.cpuTicks, b.cpuTicks);
  }
  const residual = total - idle - tracked;
  const unattributedPercent =
    (100 * Number(residual > BigInt(0) ? residual : BigInt(0))) / Number(total);
  const ac = before.acLineStatus === 1 && after.acLineStatus === 1;
  return {
    status:
      ac && unattributedPercent <= maxUnattributedPercent
        ? 'PASS'
        : 'INVALID_ENVIRONMENT',
    ac,
    unattributedPercent,
    residualTicks: residual.toString(),
    totalTicks: total.toString(),
    trackedTicks: tracked.toString(),
    elapsedMs: after.elapsedMs - before.elapsedMs,
  };
}
