import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

/** Caller owns this directory until its worker/process has fully stopped. */
export function createInstalledTestScratch() {
  const parent = realpathSync(tmpdir());
  const root = mkdtempSync(join(parent, 'aigame-capability-test-'));
  return {
    root,
    remove() {
      const canonical = realpathSync(root);
      const local = relative(parent, canonical);
      if (
        canonical !== root ||
        !local ||
        isAbsolute(local) ||
        local.startsWith('..') ||
        local.includes('/') ||
        local.includes('\\')
      )
        throw new ProjectError(
          'CAPABILITY_TEST_CLEANUP_BOUNDARY',
          'Unexpected recipe scratch location.',
        );
      rmSync(root, { recursive: true, force: true });
    },
  };
}
