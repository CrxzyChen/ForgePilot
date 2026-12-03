/** HISTORICAL R11-R18 reference; owner cancelled advancement on 2026-10-17. */
import planData from '../docs/design/ENGINE-FUNCTIONAL-PLAN.json' with { type: 'json' };
import type { RoadmapPhase } from './roadmap.ts';

export type FunctionalRoundCode =
  | 'R11'
  | 'R12'
  | 'R13'
  | 'R14'
  | 'R15'
  | 'R16'
  | 'R17'
  | 'R18';
export type BoardTrack =
  | FunctionalRoundCode
  | 'R10'
  | 'R9'
  | 'R8'
  | 'R7'
  | 'R6';
export type FunctionalTask = {
  id: string;
  phase: string;
  title: string;
  dependsOn: string[];
  entryRoundDependencies: string[];
  kind: string;
  status: string;
  runner: { status: string; command: string | null };
  evidence: string[];
  cases: Array<{
    id: string;
    scenario: string;
    expected: string;
    status: string;
  }>;
};
export type FunctionalRound = Omit<
  (typeof planData.rounds)[number],
  'tasks'
> & {
  tasks: FunctionalTask[];
  referenceQualification?: {
    identity: string;
    status: string;
    scope: string;
    evidence: string;
  };
};
export type FunctionalPlan = Omit<typeof planData, 'rounds'> & {
  rounds: FunctionalRound[];
};
const plan: FunctionalPlan = planData;
export const functionalPlan = plan;
export const functionalStatusLabel = (status: string) =>
  ({
    ACTIVE: '施工中',
    PASSED: '已通过',
    PLANNED: '未开始',
    active: '进行中',
    completed: '已完成',
    planned: '未开始',
  })[status] ?? status;
export const functionalTrackLabel = (code: FunctionalRoundCode) => {
  const round = plan.rounds.find((r) => r.code === code)!;
  return `${code} ${round.status === 'ACTIVE' ? '施工' : round.status === 'PASSED' ? '完成' : '规划'}`;
};
export const functionalRounds = plan.rounds;
export const functionalRoundCodes = functionalRounds.map(
  (round) => round.code as FunctionalRoundCode,
);
export const boardTracks: BoardTrack[] = [
  ...functionalRoundCodes,
  'R10',
  'R9',
  'R8',
  'R7',
  'R6',
];
export const functionalSharedDocuments = [
  { title: 'R11–R18 总规划', path: 'docs/rounds/ENGINE-FUNCTIONAL-ROUNDS.md' },
  { title: '机器施工计划', path: 'docs/design/ENGINE-FUNCTIONAL-PLAN.json' },
  {
    title: '公共证据与进度规则',
    path: 'docs/testing/ENGINE-FUNCTIONAL-ACCEPTANCE.md',
  },
  {
    title: '验收方案 v2',
    path: 'docs/testing/ENGINE-ACCEPTANCE-POLICY-v2.md',
  },
  {
    title: '验收预算与案例映射 v2',
    path: 'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
  },
];

export function isFunctionalRound(
  track: BoardTrack,
): track is FunctionalRoundCode {
  return functionalRoundCodes.includes(track as FunctionalRoundCode);
}

export function functionalPhases(track: FunctionalRoundCode): RoadmapPhase[] {
  const round = functionalRounds.find((item) => item.code === track);
  if (!round) throw new Error(`Unknown functional round ${track}`);
  return round.phases.map((phase) => ({
    code: phase.code,
    track,
    title: phase.title,
    duration: '按证据推进',
    status: phase.status as RoadmapPhase['status'],
    kind: 'delivery',
    outcome: `${round.title}：${phase.title}`,
    gate: '逐项案例和当前修订证据满足验收后计完成；规划、静态映射与历史PASS不计功能通过。',
    tasks: round.tasks
      .filter((task) => task.phase === phase.code)
      .map((task) => ({
        id: task.id,
        label: task.title,
        done: task.status === 'PASSED',
      })),
  }));
}

export const engineFunctionalPhases =
  functionalRoundCodes.flatMap(functionalPhases);
