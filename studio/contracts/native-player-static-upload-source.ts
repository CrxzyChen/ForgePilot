import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';
import type { PlayerStaticUploadEvent } from './native-player-static-uploads.ts';

export type StaticUploadSourceTarget = {
  format: 'native-player-static-upload-source-target/1';
  category: PlayerStaticUploadEvent['category'];
  resource: { path: string; contentSha256: string };
};
export type StaticUploadSourceVerification = {
  format: 'native-player-static-upload-source-verification/1'; sessionId: string;
  target: StaticUploadSourceTarget; contentSha256: string; bytes: number; assetKind: 'image' | 'mesh';
  scope: 'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF';
};
const invalid = () => new ProjectError('PLAYER_STATIC_UPLOAD_SOURCE_ARGUMENT', '静态上传资源定位参数无效。');
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== keys.length || Object.keys(value).some(k => !keys.includes(k))) throw invalid();
  return value as Record<string, unknown>;
}
export function parseStaticUploadSourceTarget(value: unknown): StaticUploadSourceTarget {
  assertJsonReturnBudget(value, 8192, { exceeded: invalid, invalid });
  const t = exact(value, ['format','category','resource']);
  if (t.format !== 'native-player-static-upload-source-target/1' || !['static-texture','static-mesh-texture','static-mesh-vertices','static-mesh-material-settings'].includes(t.category as string)) throw invalid();
  const r = exact(t.resource, ['path','contentSha256']);
  if (typeof r.path !== 'string' || !r.path || utf8ByteLength(r.path) > 4096 || /[\\:<>"|?*\p{Cc}\p{Cs}]/u.test(r.path) ||
      r.path.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/u.test(p) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(p) || /^\.(?:aigame|git)$/iu.test(p)) ||
      typeof r.contentSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(r.contentSha256)) throw invalid();
  const allowed = t.category === 'static-texture' ? /\.(png|jpe?g)$/iu : t.category === 'static-mesh-texture' ? /\.glb$/iu : /\.(obj|glb)$/iu;
  if (!allowed.test(r.path)) throw invalid();
  return structuredClone(value) as StaticUploadSourceTarget;
}
