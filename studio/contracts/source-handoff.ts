import {hasAsciiControl} from './ascii-control.ts';
import { utf8ByteLength } from './utf8.ts';

/** Confirmed document identities only. Draft text and live runtime state stay with their owners. */
export type SourceHandoff = {
  version: 'studio-source-handoff/1';
  projectRoot: string;
  files: Array<{ path: string; hash: string }>;
};

export function validateSourceHandoff(value: unknown): asserts value is SourceHandoff {
  const fail = () => { throw new Error('SOURCE_HANDOFF_ARGUMENT'); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail();
  const v = value as SourceHandoff;
  if (Object.keys(v).some(k => !['version', 'projectRoot', 'files'].includes(k)) ||
      v.version !== 'studio-source-handoff/1' || typeof v.projectRoot !== 'string' ||
      !v.projectRoot || v.projectRoot.length > 4096 || !Array.isArray(v.files) || v.files.length > 256) return fail();
  const paths = new Set<string>();
  for (const file of v.files) {
    if (!file || typeof file !== 'object' || Object.keys(file).some(k => k !== 'path' && k !== 'hash') ||
        typeof file.path !== 'string' || !file.path || file.path.length > 240 ||
        file.path.split('/').some(p => !p || p === '.' || p === '..') || (/[\\:]/u.test(file.path) || hasAsciiControl(file.path)) ||
        typeof file.hash !== 'string' || !/^[a-f0-9]{64}$/u.test(file.hash) || paths.has(file.path)) return fail();
    paths.add(file.path);
  }
  if (utf8ByteLength(JSON.stringify(v)) > 64 * 1024) fail();
}
