import type { EngineCapabilityRequirements } from '../contracts/engine-capabilities.ts';
import { ProjectError } from '../contracts/project.ts';

/** Structural compiler admission. Application resolves actual providers before execution. */
export function parseEngineCapabilityRequirements(value: unknown): EngineCapabilityRequirements {
  const fail = (code = 'ENGINE_CAPABILITY_REQUIREMENTS_INVALID'): never => {
    throw new ProjectError(code, 'Invalid versioned engine capability requirements.');
  };
  const exact = (v: unknown, fields: string[]): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v, k));
  if (!exact(value, ['version', 'features'])) return fail();
  if (value.version !== 'engine-capability-requirements/1') return fail('ENGINE_CAPABILITY_REQUIREMENTS_VERSION');
  if (!Array.isArray(value.features)) return fail();
  if (value.features.length > 32) return fail('ENGINE_CAPABILITY_REQUIREMENTS_LIMIT');
  const ids = new Set<string>();
  const features = value.features.map((row): EngineCapabilityRequirements['features'][number] => {
    if (!exact(row, ['id', 'contract', 'fallback']) || typeof row.id !== 'string' ||
      row.id.length > 96 || !/^[a-z0-9_.-]+:[a-z0-9_.:-]+$/.test(row.id) || ids.has(row.id) ||
      typeof row.contract !== 'number' || !Number.isInteger(row.contract) || row.contract < 1 || row.contract > 65535 ||
      (row.fallback !== 'reject' && row.fallback !== 'disable')) return fail();
    ids.add(row.id);
    return { id: row.id, contract: row.contract, fallback: row.fallback };
  });
  return { version: 'engine-capability-requirements/1', features };
}
