import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

/** Resolve only relative to engine code, never the active project's declaration. */
export function readInstalledSdkContract() {
  const path = [
    resolve(import.meta.dirname, '../../../sdk/game-sdk/game-sdk.d.ts'),
    resolve(import.meta.dirname, '../../sdk/game-sdk/game-sdk.d.ts'),
  ].find((candidate) => existsSync(candidate));
  if (!path)
    throw new ProjectError(
      'SCRIPT_API_CONTRACT_MISSING',
      '安装包缺少标准 TypeScript SDK 契约。',
    );
  const canonical = realpathSync(path);
  if (!statSync(canonical).isFile() || statSync(canonical).size > 1024 * 1024)
    throw new ProjectError(
      'SCRIPT_API_CONTRACT_INVALID',
      'Installed SDK declaration exceeds its 1 MiB limit.',
    );
  const bytes = readFileSync(canonical);
  if (bytes.length > 1024 * 1024)
    throw new ProjectError(
      'SCRIPT_API_CONTRACT_INVALID',
      'Installed SDK declaration exceeds its 1 MiB limit.',
    );
  return {
    path: canonical,
    content: bytes.toString('utf8'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
