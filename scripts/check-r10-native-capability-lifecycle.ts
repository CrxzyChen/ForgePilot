import { runCapabilityLifecycleScenario } from '../studio/capabilities/capability-lifecycle-scenario.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createAuthoringParityMcp } from '../studio/capabilities/authoring-parity-mcp-client.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-native-capability-lifecycle-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const sha = (bytes: string | Buffer) =>
  createHash('sha256').update(bytes).digest('hex');
const files = [
  ...new Set([
    ...nativeRuntimeEvidenceSources(),
    ...['studio', 'schemas', 'templates'].flatMap((root) =>
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile())
        .map((d) => join(d.parentPath, d.name).replaceAll('\\', '/')),
    ),
    'docs/testing/R10-NATIVE-WRITE-PARITY-IDENTITY-v1.json',
    'scripts/check-r10-native-capability-lifecycle.ts',
    'studio/capabilities/capability-lifecycle-scenario.ts',
    'scripts/r10/native-mcp-client.ts',
    'docs/testing/R10-NATIVE-CAPABILITY-LIFECYCLE-v1.json',
    'studio/workspace/changesets/index.ts',
    'studio/commands/domains/changesets.ts',
    'studio/workspace/studio-command-registry.ts',
    'studio/server/engine-mcp-server.ts',
    'studio/capabilities/capability-registry.ts',
    'studio/presentation/native-render-projection.ts',
    'studio/presentation/native-render3d.ts',
    'studio/presentation/runtime-projection.ts',
    'studio/workspace/scene-authoring-service.ts',
    'studio/compiler/native-project-loader.ts',
    'target/debug/game-runtime.exe',
    'target/debug/kernelctl.exe',
  ]),
];
const fingerprint = () =>
  Object.fromEntries(files.map((f) => [f, sha(readFileSync(f))]));
const hashes = fingerprint();
writeFileSync(
  join(output, 'source-hashes.json'),
  JSON.stringify(hashes, null, 2),
);

try {
  const result = await runCapabilityLifecycleScenario({
    output,
    templateRoot: resolve('templates'),
    kernelCliPath: resolve('target/debug/kernelctl.exe'),
    createMcp: (projectRoot) =>
      createAuthoringParityMcp({
        projectRoot,
        entry: resolve('studio/server/engine-mcp-server.ts'),
        kernelCliPath: resolve('target/debug/kernelctl.exe'),
        worldRuntimePath: resolve('target/debug/game-runtime.exe'),
        playerPath: resolve('target/debug/ai-game-player.exe'),
      }),
  });
  assert.deepEqual(
    fingerprint(),
    hashes,
    'Write parity implementation inputs changed',
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        ...result,
        hashes,
        hashesVerified: true,
        inputCoverage: 'EXPLICIT_INVENTORY',
      },
      null,
      2,
    ),
  );
  console.log('PASS native capability lifecycle', output);
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        error:
          error instanceof Error
            ? { message: error.message, stack: error.stack }
            : String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
