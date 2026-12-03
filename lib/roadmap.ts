/** Sole active delivery projection. Historical rounds are not imported at runtime. */
export {
  enginePlan,
  milestones,
  tasks,
  completedTasks,
  nextTask,
  taskStatusLabel,
  engineDocuments,
  engineStatusText,
} from './engine-product.ts';
export type { EngineTask } from './engine-product.ts';
// Historical test types only; no historical runtime state enters the active board.
export type {
  PhaseStatus,
  RoadmapTrack,
  RoadmapPhase,
} from './historical-roadmap.ts';
