import { copyFileSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';

export const STUDIO_STARTUP_FILES = Object.freeze({
  launcher: 'AI Game Studio.exe',
  runtime: 'AI Game Studio Runtime.exe',
});

/** Populate a newly prepared Windows runtime directory, never an active client. */
export function prepareStudioBootstrap(bundleRoot, launcherPath) {
  const launcher = join(bundleRoot, STUDIO_STARTUP_FILES.launcher);
  const runtime = join(bundleRoot, STUDIO_STARTUP_FILES.runtime);
  if (existsSync(launcher) || existsSync(runtime)) throw Error('STUDIO_STARTUP_DESTINATION_EXISTS');
  copyFileSync(launcherPath, launcher);
  renameSync(join(bundleRoot, 'electron.exe'), runtime);
  return { launcher, runtime };
}
