import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

declare const __AIGAME_ISOLATED_FRAMEWORK_ROOT__: string | undefined;

function frameworkRoot(): string {
  if (
    typeof __AIGAME_ISOLATED_FRAMEWORK_ROOT__ === 'string' &&
    __AIGAME_ISOLATED_FRAMEWORK_ROOT__
  )
    return __AIGAME_ISOLATED_FRAMEWORK_ROOT__;
  const directory = dirname(fileURLToPath(import.meta.url));
  return resolve(
    directory,
    import.meta.url.endsWith('.ts') ? '../..' : '../../..',
  );
}

/** Fixed installed binaries only; never derive an executable from a project/task payload. */
export function computeNativePath(
  name: 'game-runtime' | 'studio-compute-guard',
): string {
  const executable = process.platform === 'win32' ? `${name}.exe` : name;
  const root = frameworkRoot();
  const packaged = resolve(root, 'bin', executable);
  return import.meta.url.endsWith('.ts')
    ? resolve(root, 'target/debug', executable)
    : existsSync(packaged)
      ? packaged
      : resolve(root, 'target/debug', executable);
}

/** Fixed installed UI font; project/task paths and the working directory are irrelevant. */
export function computeInstalledUiFontPath(): string {
  return resolve(
    frameworkRoot(),
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
  );
}
