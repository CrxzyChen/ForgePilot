import { ProjectError } from './project.ts';

/** Host-selected admission contract; absent keeps the original proposal limits. */
export type ChangeSetCapacity = 'changeset-capacity/2';
const legacy = Object.freeze({ operations: 16, files: 16, inputBytes: 64 * 1024 * 1024 });
const authoring = Object.freeze({ operations: 64, files: 32, inputBytes: 64 * 1024 * 1024 });

export function changeSetCapacity(value?: unknown) {
  if (value === undefined) return legacy;
  if (value === 'changeset-capacity/2') return authoring;
  throw new ProjectError('CHANGESET_CAPACITY_UNSUPPORTED', 'Unsupported ChangeSet capacity contract.');
}
