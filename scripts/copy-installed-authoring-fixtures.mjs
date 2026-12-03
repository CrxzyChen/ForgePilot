import { cpSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

/** Build-owned resources for fixed recipes; project callers cannot select paths. */
export function copyInstalledAuthoringFixtures(root, electronOutput) {
  const destination = resolve(
    electronOutput,
    'authoring-test/fixtures/animation',
  );
  mkdirSync(destination, { recursive: true });
  cpSync(resolve(root, 'fixtures/r10/native-animation-project'), destination, {
    recursive: true,
  });
}
