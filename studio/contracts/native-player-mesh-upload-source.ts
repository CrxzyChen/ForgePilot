import { utf8ByteLength } from './utf8.ts';
import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';
import type { PlayerUploadSource } from './native-player-uploads.ts';

export type MeshUploadSourceTarget = {
  format: 'native-player-mesh-upload-source-target/1'; kind: 'component';
  source: Extract<PlayerUploadSource, { format: string }>;
  objectId: string; componentId: string; componentType: 'render:mesh3d' | 'render:material';
} | {
  format: 'native-player-mesh-upload-source-target/1'; kind: 'resource';
  role: 'mesh' | 'normal' | 'metallicRoughness'; resource: { path: string; contentSha256: string };
};
export type MeshUploadResourceTarget = Extract<MeshUploadSourceTarget, {kind:'resource'}>;
export type MeshUploadComponentTarget = Extract<MeshUploadSourceTarget, {kind:'component'}>;
export type MeshUploadSourceVerification = {
  format: 'native-player-mesh-upload-source-verification/1'; sessionId: string;
  target: MeshUploadSourceTarget; contentSha256: string; bytes: number; assetKind: 'scene' | 'mesh' | 'image';
  scope: 'CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF' | 'CURRENT_RESOURCE_BYTES_NOT_EVENT_AUTHENTICATION_OR_REFERRER_PROOF';
};
const invalid = () => new ProjectError('PLAYER_MESH_UPLOAD_SOURCE_ARGUMENT', '网格上传来源定位参数无效。');
const semantic = (v: unknown): v is string => typeof v === 'string' && utf8ByteLength(v) <= 4096 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
const hash = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/u.test(v);
function exact(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k))) throw invalid();
  return v as Record<string, unknown>;
}
function path(v: unknown): v is string {
  return typeof v === 'string' && !!v && utf8ByteLength(v) <= 4096 && !/[\\:<>"|?*\p{Cc}\p{Cs}]/u.test(v) &&
    !v.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/u.test(p) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu.test(p) || /^\.(?:aigame|git)$/iu.test(p));
}
export function parseMeshUploadSourceTarget(value: unknown): MeshUploadSourceTarget {
  assertJsonReturnBudget(value, 8192, { exceeded: invalid, invalid });
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('kind' in value)) throw invalid();
  if (value.kind === 'component') {
    const t = exact(value, ['format','kind','source','objectId','componentId','componentType']);
    if (t.format !== 'native-player-mesh-upload-source-target/1' || !semantic(t.objectId) || !semantic(t.componentId) || !['render:mesh3d','render:material'].includes(t.componentType as string)) throw invalid();
    const s = exact(t.source, ['format','selection','sceneId','path','sourceSha256','sourceRevision']);
    if (s.format !== 'native-scene-source-address/1' || (s.selection !== null && !semantic(s.selection)) || !semantic(s.sceneId) || !path(s.path) || !hash(s.sourceSha256) || !hash(s.sourceRevision)) throw invalid();
  } else if (value.kind === 'resource') {
    const t = exact(value, ['format','kind','role','resource']);
    if (t.format !== 'native-player-mesh-upload-source-target/1' || !['mesh','normal','metallicRoughness'].includes(t.role as string)) throw invalid();
    const r = exact(t.resource, ['path','contentSha256']);
    if (!path(r.path) || !hash(r.contentSha256) || !(t.role === 'mesh' ? /\.(obj|glb)$/iu : /\.(png|jpe?g)$/iu).test(r.path)) throw invalid();
  } else throw invalid();
  return structuredClone(value) as MeshUploadSourceTarget;
}
