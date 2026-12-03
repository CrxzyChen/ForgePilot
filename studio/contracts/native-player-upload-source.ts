import { ProjectError } from './project.ts';
import { assertJsonReturnBudget } from './json-return-budget.ts';
import type { PlayerUploadSource } from './native-player-uploads.ts';

export type UploadSourceTarget = {
  format: 'native-player-upload-source-target/1';
  source: Extract<PlayerUploadSource, { format: string }>;
  objectId: string; componentId: string; field: string | null;
};
export type UploadSourceVerification = {
  format: 'native-player-upload-source-verification/1'; sessionId: string;
  target: UploadSourceTarget; sourceSha256: string;
  scope: 'CURRENT_RAW_SOURCE_AND_SEMANTIC_MEMBERSHIP_NOT_CAUSAL_PROOF';
};
const invalid = () => new ProjectError('PLAYER_UPLOAD_SOURCE_ARGUMENT', '上传来源定位参数无效。');
const semantic = (v: unknown): v is string => typeof v === 'string' && v.length <= 4096 && /^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(v);
function exact(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || Object.keys(v).some(k => !keys.includes(k))) throw invalid();
  return v as Record<string, unknown>;
}
export function parseUploadSourceTarget(value: unknown): UploadSourceTarget {
  assertJsonReturnBudget(value, 8192, { exceeded: invalid, invalid });
  const t = exact(value, ['format','source','objectId','componentId','field']);
  if (t.format !== 'native-player-upload-source-target/1' || !semantic(t.objectId) || !semantic(t.componentId) ||
      (t.field !== null && !['size','layer','tint','pivot','atlasRegion','texture'].includes(t.field as string))) throw invalid();
  const s = exact(t.source, ['format','selection','sceneId','path','sourceSha256','sourceRevision']);
  if (s.format !== 'native-scene-source-address/1' || (s.selection !== null && !semantic(s.selection)) || !semantic(s.sceneId) ||
      typeof s.sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(s.sourceSha256) || typeof s.sourceRevision !== 'string' || !/^[a-f0-9]{64}$/u.test(s.sourceRevision) ||
      typeof s.path !== 'string' || !s.path || /[\\:]/u.test(s.path) || s.path.split('/').some(p => !p || p === '.' || p === '..' || /[. ]$/u.test(p)) ||
      s.path.startsWith('.aigame/')) throw invalid();
  for (const character of s.path) { const n = character.codePointAt(0)!; if (n < 32 || n === 127 || (n >= 0xd800 && n <= 0xdfff)) throw invalid(); }
  return structuredClone(value) as UploadSourceTarget;
}
