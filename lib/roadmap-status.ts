import type { RoadmapPhase, RoadmapTrack } from './roadmap';

const percent = (done: number, total: number) =>
  total ? Math.round((done * 100) / total) : 0;

export function summarizeRoadmap(phases: RoadmapPhase[], track: RoadmapTrack) {
  const current = phases.filter((p) => p.track === track);
  const tasks = phases.flatMap((p) => p.tasks);
  const baseline = phases
    .filter((p) => p.track !== track)
    .flatMap((p) => p.tasks);
  const preparation = current
    .filter((p) => p.kind === 'preparation')
    .flatMap((p) => p.tasks);
  const delivery = current
    .filter((p) => p.kind !== 'preparation')
    .flatMap((p) => p.tasks);
  const done = tasks.filter((t) => t.done).length;
  const roundDone = delivery.filter((t) => t.done).length;
  const currentPhase =
    current.find((p) => p.status === 'active') ??
    current.find((p) => p.status !== 'completed') ??
    current.at(-1);
  return {
    currentPhase,
    nextTask: currentPhase?.tasks.find((t) => !t.done)?.label,
    done,
    total: tasks.length,
    baselineDone: baseline.filter((t) => t.done).length,
    baselineTotal: baseline.length,
    preparationDone: preparation.filter((t) => t.done).length,
    preparationTotal: preparation.length,
    roundDone,
    roundTotal: delivery.length,
    blocked: current.filter((p) => p.status === 'blocked').length,
    overallProgress: percent(done, tasks.length),
    roundProgress: percent(roundDone, delivery.length),
  };
}
