import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { resolve, sep } from 'node:path';

// Test-owned subprocess only. Count real durable reads without importing or
// replacing the ChangeSet service, command registry, or MCP dispatch.
if (resolve(process.argv[1] ?? '') === resolve('studio/server/engine-mcp-server.ts')) {
  const root = process.env.AIGAME_R17_READ_OBSERVER_PROJECT;
  const log = process.env.AIGAME_R17_READ_OBSERVER_LOG;
  if (!root || !log || !resolve(root).startsWith(resolve('artifacts/engine-functional/r17-change-read-once') + sep))
    throw Error('Missing owned read observer scope');
  const changes = resolve(root, '.aigame/local/changes') + sep;
  const original = fs.readFileSync;
  fs.readFileSync = function(path, ...args) {
    if (typeof path === 'string' && resolve(path).startsWith(changes) && path.endsWith('.json'))
      fs.appendFileSync(log, JSON.stringify({ pid: process.pid, path: resolve(path) }) + '\n');
    return original.call(this, path, ...args);
  };
  syncBuiltinESMExports();
}
