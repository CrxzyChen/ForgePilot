import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { assertModelTransactionPaths } from '../compiler/resource-path.ts';
import { MODEL_PREVIEW_SETTINGS_PATH, modelPreviewSettingsHash, parseModelPreviewSettings } from './model-preview-settings.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

export function readModelPreviewSettings(root: string, expectedHash: string) {
  modelPreviewSettingsHash(expectedHash);
  const path = MODEL_PREVIEW_SETTINGS_PATH;
  assertModelTransactionPaths(root, [path]);
  const target = join(root, path);
  if (!statSync(target).isFile() || statSync(target).size > 65536)
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS_BUDGET',
      path,
      'Expected preview settings file within 65536 bytes.',
    );
  const bytes = readFileSync(target);
  if (bytes.length > 65536)
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS_BUDGET',
      path,
      'Preview settings exceeded budget while reading.',
    );
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== expectedHash)
    throw new ModelDocumentError(
      'MODEL_PREVIEW_SETTINGS_CONFLICT',
      path,
      'Preview settings changed; read the new revision before observing.',
    );
  return {
    settings: parseModelPreviewSettings(bytes.toString('utf8')),
    guard: { path, sha256, bytes: bytes.length },
  };
}
