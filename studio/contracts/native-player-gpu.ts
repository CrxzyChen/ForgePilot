import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';

export type PlayerGpuSnapshot = {
  format: 'native-player-gpu-observation/1'; tick: number; frame: number; deviceGeneration: number; backend: string;
  sourceTick: number | null; sourceSession: string | null; sourceGeneration: number | null;
  rawStart: string; rawEnd: string; mainRenderPassMs: number; timestampPeriodNs: number;
  presentSubmitted: true; scope: string; qualification: 'NOT_EVALUATED';
};
export type PlayerGpuSnapshotV2 = Omit<PlayerGpuSnapshot, 'format'> & {
  format: 'native-player-gpu-observation/2';
  shadowRenderPass: { status: 'MEASURED'; rawStart: string; rawEnd: string; durationMs: number }
    | { status: 'NOT_EXECUTED'; rawStart: null; rawEnd: null; durationMs: null };
};
export type PlayerGpuObservation = PlayerGpuSnapshot | PlayerGpuSnapshotV2;
const invalid = (): never => { throw new ProjectError('PLAYER_CONTROL_PROTOCOL', 'Invalid GPU observation.'); };
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const raw = (v: unknown): v is string => typeof v === 'string' && /^(0|[1-9][0-9]{0,19})$/u.test(v) && BigInt(v) <= BigInt('18446744073709551615');
export function validatePlayerGpuSnapshot(value: unknown): asserts value is PlayerGpuSnapshot {
  const keys = ['format','tick','frame','deviceGeneration','backend','sourceTick','sourceSession','sourceGeneration','rawStart','rawEnd','mainRenderPassMs','timestampPeriodNs','presentSubmitted','scope','qualification'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) return invalid();
  const v = value as Record<string, unknown>;
  if (v.format !== 'native-player-gpu-observation/1' || v.qualification !== 'NOT_EVALUATED' || v.presentSubmitted !== true ||
      !uint(v.tick) || !uint(v.frame) || v.frame < 1 || !uint(v.deviceGeneration) || v.deviceGeneration < 1 ||
      (v.sourceTick !== null && (!uint(v.sourceTick) || v.sourceTick > v.tick)) || (v.sourceGeneration !== null && !uint(v.sourceGeneration)) ||
      (v.sourceSession !== null && (typeof v.sourceSession !== 'string' || !/^session:[A-Za-z0-9_-]+$/u.test(v.sourceSession) || utf8ByteLength(v.sourceSession) > 256)) ||
      !['Vulkan','Dx12','Metal','Gl','BrowserWebGpu','Noop'].includes(v.backend as string) || !raw(v.rawStart) || !raw(v.rawEnd) || BigInt(v.rawEnd) < BigInt(v.rawStart) ||
      typeof v.timestampPeriodNs !== 'number' || !Number.isFinite(v.timestampPeriodNs) || v.timestampPeriodNs <= 0 ||
      typeof v.mainRenderPassMs !== 'number' || !Number.isFinite(v.mainRenderPassMs) || v.mainRenderPassMs < 0 ||
      v.mainRenderPassMs !== Number(BigInt(v.rawEnd) - BigInt(v.rawStart)) * v.timestampPeriodNs / 1000000 ||
      v.scope !== 'Geometry-to-display GPU elapsed span, including intervening compute/copy work (such as automatic exposure), not an isolated main render pass. mainRenderPassMs is the legacy field name. Excludes preceding/following commands, initial queue wait, presentation, compositor and physical scanout.' ||
      utf8ByteLength(JSON.stringify(value)) > 16384) return invalid();
}

export function validatePlayerGpuSnapshotV2(value: unknown): asserts value is PlayerGpuSnapshotV2 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const v = value as Record<string, unknown>;
  if (v.format !== 'native-player-gpu-observation/2' ||
      v.scope !== 'Geometry-to-display GPU elapsed span, including intervening compute/copy work (such as automatic exposure), plus an optional separately timed shadow depth pass. mainRenderPassMs is the legacy span field, not an isolated main pass. Excludes preceding/following commands, initial queue wait, presentation, compositor and physical scanout; overlapping spans must not be summed.' ||
      utf8ByteLength(JSON.stringify(value)) > 16384) return invalid();
  const { shadowRenderPass, ...main } = v;
  validatePlayerGpuSnapshot({ ...main, format: 'native-player-gpu-observation/1',
    scope: 'Geometry-to-display GPU elapsed span, including intervening compute/copy work (such as automatic exposure), not an isolated main render pass. mainRenderPassMs is the legacy field name. Excludes preceding/following commands, initial queue wait, presentation, compositor and physical scanout.' });
  if (!shadowRenderPass || typeof shadowRenderPass !== 'object' || Array.isArray(shadowRenderPass)) return invalid();
  const s = shadowRenderPass as Record<string, unknown>;
  const keys = ['status', 'rawStart', 'rawEnd', 'durationMs'];
  if (Object.keys(s).length !== keys.length || Object.keys(s).some(k => !keys.includes(k))) return invalid();
  if (s.status === 'NOT_EXECUTED') {
    if (s.rawStart !== null || s.rawEnd !== null || s.durationMs !== null) return invalid();
  } else if (s.status === 'MEASURED') {
    if (!raw(s.rawStart) || !raw(s.rawEnd) || BigInt(s.rawEnd) < BigInt(s.rawStart) ||
        BigInt(s.rawEnd) > BigInt(v.rawStart as string) || typeof s.durationMs !== 'number' ||
        !Number.isFinite(s.durationMs) || s.durationMs < 0 ||
        s.durationMs !== Number(BigInt(s.rawEnd) - BigInt(s.rawStart)) * (v.timestampPeriodNs as number) / 1000000) return invalid();
  } else return invalid();
}
