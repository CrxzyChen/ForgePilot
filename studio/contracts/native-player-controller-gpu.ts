import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';

export type PlayerControllerGpuSnapshot = {
  format: 'native-player-controller-gpu/1';
  source: { session: string; revision: string; scene: string; tick: number };
  deviceGeneration: number; backend: string; updatedInstances: string[]; partDeformations: number;
  resources: { controller: { path: string; sha256: string }; base: { path: string; sha256: string };
    parts: { resource: string; sourceHash: string; skinId: string; animationPath: string; animationHash: string }[] };
  passes: { stage: 'morph-skin' | 'validate-pack'; rawStart: string; rawEnd: string; durationMs: number }[];
  timestampPeriodNs: number; scope: string; qualification: 'NOT_EVALUATED';
};
const invalid = (): never => { throw new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid controller GPU observation.'); };
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) return invalid();
  return value as Record<string, unknown>;
}
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
const id = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) <= 256 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const path = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) > 0 && utf8ByteLength(v) <= 1024 && !/[\\:\p{Cc}]/u.test(v) && !v.split('/').some(p => !p || p === '.' || p === '..');
const raw = (v: unknown): v is string => typeof v === 'string' && /^(0|[1-9][0-9]{0,19})$/u.test(v) && BigInt(v) <= BigInt('18446744073709551615');
export function validatePlayerControllerGpuSnapshot(value: unknown): asserts value is PlayerControllerGpuSnapshot {
  const v = exact(value, ['format','source','deviceGeneration','backend','updatedInstances','partDeformations','resources','passes','timestampPeriodNs','scope','qualification']);
  if (v.format !== 'native-player-controller-gpu/1' || v.qualification !== 'NOT_EVALUATED' || !uint(v.deviceGeneration) || v.deviceGeneration < 1 ||
      !['Vulkan','Dx12','Metal','Gl','BrowserWebGpu','Noop'].includes(v.backend as string) ||
      !Array.isArray(v.updatedInstances) || v.updatedInstances.length < 1 || v.updatedInstances.length > 32 || !v.updatedInstances.every(id) || new Set(v.updatedInstances).size !== v.updatedInstances.length ||
      typeof v.timestampPeriodNs !== 'number' || !Number.isFinite(v.timestampPeriodNs) || v.timestampPeriodNs <= 0 ||
      v.scope !== 'Two controller compute passes for the listed updated inputs; source Tick is submission input, not display/publication. Aggregate stage costs; excludes uploads, other animation, queue wait, render/presentation/compositor and scanout.') return invalid();
  const source = exact(v.source, ['session','revision','scene','tick']);
  if (!id(source.session) || !source.session.startsWith('session:') || !hash(source.revision) || !id(source.scene) || !uint(source.tick)) return invalid();
  const resources = exact(v.resources, ['controller','base','parts']);
  for (const name of ['controller','base']) { const r = exact(resources[name], ['path','sha256']); if (!path(r.path) || !hash(r.sha256)) return invalid(); }
  if (!Array.isArray(resources.parts) || ![1,4].includes(resources.parts.length) || !uint(v.partDeformations) || v.partDeformations !== resources.parts.length * v.updatedInstances.length) return invalid();
  const parts = new Set<string>();
  for (const item of resources.parts) {
    const p = exact(item, ['resource','sourceHash','skinId','animationPath','animationHash']);
    if (!id(p.resource) || parts.has(p.resource) || !hash(p.sourceHash) || !id(p.skinId) || !path(p.animationPath) || !hash(p.animationHash)) return invalid();
    parts.add(p.resource);
  }
  if (!Array.isArray(v.passes) || v.passes.length !== 2) return invalid();
  let previous = BigInt(0);
  for (const [index, item] of v.passes.entries()) {
    const p = exact(item, ['stage','rawStart','rawEnd','durationMs']);
    if (p.stage !== ['morph-skin','validate-pack'][index] || !raw(p.rawStart) || !raw(p.rawEnd) || BigInt(p.rawStart) < previous || BigInt(p.rawEnd) < BigInt(p.rawStart) ||
        typeof p.durationMs !== 'number' || !Number.isFinite(p.durationMs) || p.durationMs < 0 ||
        p.durationMs !== Number(BigInt(p.rawEnd) - BigInt(p.rawStart)) * v.timestampPeriodNs / 1000000) return invalid();
    previous = BigInt(p.rawEnd);
  }
  if (utf8ByteLength(JSON.stringify(value)) > 16384) return invalid();
}
