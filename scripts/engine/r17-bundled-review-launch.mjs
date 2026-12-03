import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const sha = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
export function bundledReviewLaunch() {
  const index = process.argv.indexOf('--bundled');
  if (index < 0) return null;
  const path = process.argv[index + 1];
  assert(path, 'A frozen private launch is required after --bundled');
  const launch = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(launch.version, 'r17-bundled-authoring-launch/1');
  assert.equal(launch.installed, false);
  assert.equal(launch.activeClientReplaced, false);
  assert.equal(
    resolve(launch.server),
    resolve(launch.root, 'dist/electron/engine-mcp/server.js'),
  );
  assert.equal(
    existsSync(join(launch.root, 'studio')),
    false,
    'No source-tree fallback in the private build',
  );
  for (const [file, hash] of Object.entries({
    ...launch.sources,
    ...launch.hashes,
  }))
    assert.equal(sha(file), hash, file);
  for (const entry of [
    'engine-mcp/server.js',
    'compute-service/host.js',
    'changeset-preview-worker/worker.js',
    'workspace-lock-worker/worker.js',
  ])
    assert(launch.hashes[join(launch.root, 'dist/electron', entry)]);
  return {
    path,
    ...launch,
    host: {
      entry: launch.server,
      env: launch.env,
      kernelCliPath: launch.env.AIGAME_STUDIO_KERNEL_CLI,
      worldRuntimePath: launch.env.AIGAME_STUDIO_WORLD_RUNTIME,
      playerExecutable: launch.env.AIGAME_STUDIO_GAME_RUNTIME,
    },
  };
}

/** Observe actual live OS processes after a successful bundled proposal. */
export function observeBundledReviewHost(launch, out, artifacts) {
  if (!launch || launch.observed) return;
  const script = resolve('scripts/engine/observe-r17-bundled-review.ps1');
  const stdout = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-File', script, '-Root', launch.root],
    {
      windowsHide: true,
      encoding: 'utf8',
      timeout: 15000,
      maxBuffer: 1024 * 1024,
    },
  );
  const processes = JSON.parse(stdout.replace(/^\uFEFF/u, ''));
  assert(Array.isArray(processes));
  const commands = processes.map((p) =>
    String(p.CommandLine).replaceAll('\\', '/'),
  );
  assert(
    commands.some((c) => c.includes(launch.server.replaceAll('\\', '/'))),
    'Actual bundled MCP process missing',
  );
  assert(
    commands.some((c) =>
      c.includes(
        join(launch.root, 'dist/electron/compute-service/host.js').replaceAll(
          '\\',
          '/',
        ),
      ),
    ),
    'Actual ordinary bundled compute host missing',
  );
  const path = join(out, 'live-bundled-hosts.json');
  writeFileSync(
    path,
    JSON.stringify(
      {
        processes,
        sourceFallback: false,
        scope: 'Live MCP and compute entry paths, not timing qualification',
      },
      null,
      2,
    ),
  );
  artifacts.push(path);
  launch.observed = true;
}
