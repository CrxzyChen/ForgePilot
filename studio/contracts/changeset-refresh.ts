import type { StudioChangeSet } from './commands/changesets.ts';
import { ProjectError } from './project.ts';

export const CHANGESET_REFRESH_LIMIT = 64;
export type ChangeSetRefresh =
  | { format: 'changeset-refresh/1'; projectRoot: string; scope: 'all' }
  | { format: 'changeset-refresh/1'; projectRoot: string; scope: 'records'; ids: string[] };
export type SelectedChangeSet = { id: string; change: StudioChangeSet | null };
const semanticId = /^changeset:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;

export function parseChangeSetSelection(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > CHANGESET_REFRESH_LIMIT ||
      value.some(id => typeof id !== 'string' || !semanticId.test(id)) || new Set(value).size !== value.length)
    throw new ProjectError('CHANGESET_REFRESH_INVALID', '提案刷新选择为空、重复、过大或包含无效 ID。');
  return [...value] as string[];
}

export function parseChangeSetRefresh(value: unknown): ChangeSetRefresh {
  if (!value || typeof value !== 'object')
    throw new ProjectError('CHANGESET_REFRESH_INVALID', '提案刷新通知无效。');
  const v = value as Record<string, unknown>;
  if (v.format !== 'changeset-refresh/1' || typeof v.projectRoot !== 'string' || !v.projectRoot ||
      Object.keys(v).some(k => !['format', 'projectRoot', 'scope', 'ids'].includes(k)))
    throw new ProjectError('CHANGESET_REFRESH_INVALID', '提案刷新版本或项目绑定无效。');
  if (v.scope === 'all' && !('ids' in v))
    return { format: v.format, projectRoot: v.projectRoot, scope: 'all' };
  if (v.scope === 'records')
    return { format: v.format, projectRoot: v.projectRoot, scope: 'records', ids: parseChangeSetSelection(v.ids) };
  throw new ProjectError('CHANGESET_REFRESH_INVALID', '提案刷新范围无效。');
}

export function parseSelectedChangeSetRequest(value: unknown, projectRoot: string) {
  if (!value || typeof value !== 'object')
    throw new ProjectError('CHANGESET_REFRESH_INVALID', '提案读取请求无效。');
  const v = value as Record<string, unknown>;
  if (v.projectRoot !== projectRoot)
    throw new ProjectError('WORKSPACE_CHANGED', '项目已切换，请刷新当前项目。');
  if (Object.keys(v).some(k => k !== 'projectRoot' && k !== 'ids'))
    throw new ProjectError('CHANGESET_REFRESH_INVALID', '提案读取请求包含未知字段。');
  return parseChangeSetSelection(v.ids);
}
