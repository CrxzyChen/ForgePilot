/** Project-owned capacity targets. They never change parser safety or visual content. */
export const RESOURCE_BUDGET_PATH = 'settings/resource-budget.json';
export const PROJECT_SCALES = ['small', 'medium', 'large'] as const;
export const TARGET_DEVICES = ['integrated', 'discrete'] as const;
export type ProjectScale = (typeof PROJECT_SCALES)[number];
export type TargetDevice = (typeof TARGET_DEVICES)[number];
export type ResourceBudgetLimits = {
  /** Distinct immutable animation sources pinned by a render session. Version 1 allows 16. */
  animationSourceEntries?: number;
  /** Retained animation source bytes plus its parsed heap allocation. */
  animationSourceResidentBytes: number;
  /** Retained encoded mesh inputs, excluding parsed models. */
  animationModelResidentBytes: number;
  /** Parsed model heap, including decoded textures and vertex identities. */
  animationDecodedResidentBytes: number;
  /** Renderer-owned resource payload; not a physical VRAM measurement. */
  gpuResidentBytes: number;
  /** Maximum owned visual frame. The reliable presentation queue holds four such frames. */
  presentationFrameBytes?: number;
  /** Sum of unique published resource file sizes. */
  catalogSourceBytes?: number;
};
export type ProjectResourceBudget = {
  version: 'project-resource-budget/1' | 'project-resource-budget/2' | 'project-resource-budget/3';
  projectScale: ProjectScale;
  targetDevice: TargetDevice;
  limits?: Partial<ResourceBudgetLimits>;
};
export type ResolvedResourceBudget = {
  version: 'resource-budget/1' | 'resource-budget/2' | 'resource-budget/3';
  projectScale: ProjectScale;
  targetDevice: TargetDevice;
  limits: ResourceBudgetLimits;
};

const MiB = 1024 * 1024;
/** Omitted settings use the existing 768 MiB GPU and 64/128 MiB mesh capacities. */
export function resourceBudgetDefaults(projectScale: ProjectScale = 'small', targetDevice: TargetDevice = 'integrated'): ResolvedResourceBudget {
  const size = projectScale === 'small' ? 1 : projectScale === 'medium' ? 2 : 4;
  return {
    version: 'resource-budget/1', projectScale, targetDevice,
    limits: {
      animationSourceResidentBytes: 64 * size * MiB,
      animationModelResidentBytes: 64 * size * MiB,
      animationDecodedResidentBytes: 128 * size * MiB,
      gpuResidentBytes: (targetDevice === 'integrated' ? 768 : projectScale === 'small' ? 1024 : projectScale === 'medium' ? 1536 : 3072) * MiB,
    },
  };
}
