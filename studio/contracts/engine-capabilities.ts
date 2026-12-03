/** Project requests, never a claim of installed implementation/device support. */
export type EngineCapabilityRequirements = {
  version: 'engine-capability-requirements/1';
  features: Array<{ id: string; contract: number; fallback: 'reject' | 'disable' }>;
};
