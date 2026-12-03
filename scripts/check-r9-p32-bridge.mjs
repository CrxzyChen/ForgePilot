import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';

const audioMaster = process.argv.includes('--audio-master');
const output = mkdtempSync(
  resolve(
    audioMaster ? 'artifacts/r9-audio-master-' : 'artifacts/r9-p32-bridge-',
  ),
);
const app = join(output, 'app');
mkdirSync(join(app, 'target/debug'), { recursive: true });
cpSync('package.json', join(app, 'package.json'));
cpSync('templates', join(app, 'templates'), { recursive: true });
for (const name of [
  'kernelctl',
  'game-runtime',
  'ai-game-player',
  'studio-compute-guard',
])
  cpSync(`target/debug/${name}.exe`, join(app, `target/debug/${name}.exe`));
const execute = (label, script, env, args = []) => {
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
  writeFileSync(
    join(output, `${label}.log`),
    (result.stdout ?? '') + (result.stderr ?? '') + String(result.error ?? ''),
  );
  assert.equal(
    result.status,
    0,
    `${label}: ${result.stdout}\n${result.stderr}\n${result.error ?? ''}`,
  );
  console.log(`PASS ${label}`);
};
execute('isolated-build', 'scripts/build-electron.mjs', {
  AIGAME_STUDIO_BUILD_OUTPUT: join(app, 'dist/electron'),
});
const entry = join(app, 'dist/electron/engine-mcp/server.js');
if (audioMaster)
  execute(
    'audio-master',
    'scripts/check-p31-audio-master.ts',
    {
      AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'source-service'),
    },
    [
      resolve('target/debug/ai-game-player.exe'),
      entry,
      process.execPath,
      resolve('target/debug/kernelctl.exe'),
    ],
  );
else
  execute('p32-protocol', 'scripts/check-p32-agent-completion-bridge.ts', {
    AIGAME_P32_MCP_ENTRY: entry,
    AIGAME_P32_NATIVE_DIRECTORY: join(app, 'target/debug'),
    AIGAME_COMPUTE_SERVICE_DIRECTORY: join(output, 'service'),
    AIGAME_STUDIO_THREAD_BINDING: '',
    AIGAME_STUDIO_ASSET_BROKER_URL: '',
    AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
  });
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      scenario: audioMaster ? 'audio-master' : 'p32-completion',
      scope:
        'Current bundled MCP protocol regression in isolated app; no installation or release',
      entry,
      bundleSha256: hash(entry),
      sources: Object.fromEntries(
        [
          'scripts/check-p32-agent-completion-bridge.ts',
          'scripts/check-p31-audio-master.ts',
          'scripts/check-r9-p32-bridge.mjs',
          'studio/server/engine-mcp-server.ts',
          'studio/workspace/changesets/index.ts',
        ].map((p) => [p, hash(p)]),
      ),
      node: process.version,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify({ passed: true, output }));
