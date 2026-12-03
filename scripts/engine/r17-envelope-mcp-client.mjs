import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';

/** Observe the actual wire, not re-serialization of an inner diagnostic DTO. */
export function envelopeClient(root, transcript, host = {}) {
  const child = spawn(
    process.execPath,
    [
      host.entry ?? resolve('studio/server/engine-mcp-server.ts'),
      '--project',
      root,
    ],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...host.env,
        AIGAME_STUDIO_THREAD_BINDING: '',
        AIGAME_STUDIO_ASSET_BROKER_URL: '',
        AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
        AIGAME_STUDIO_KERNEL_CLI:
          host.kernelCliPath ?? resolve('target/debug/kernelctl.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME:
          host.worldRuntimePath ?? resolve('target/debug/game-runtime.exe'),
        AIGAME_STUDIO_GAME_RUNTIME:
          host.playerExecutable ?? resolve('target/debug/ai-game-player.exe'),
      },
    },
  );
  let next = 0,
    stderr = '',
    totalBytes = 0;
  const pending = new Map();
  const fail = (error) => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    pending.clear();
  };
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.stderr.on('data', (b) => {
    stderr = (stderr + b.toString()).slice(-65536);
  });
  const exited = new Promise((done) =>
    child.once('close', (code) => {
      fail(Error(`MCP exit ${code}: ${stderr}`));
      done(code);
    }),
  );
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      const bytes = Buffer.byteLength(line + '\n');
      totalBytes += bytes;
      assert(totalBytes <= 32 * 1024 * 1024, 'observer wire budget');
      appendFileSync(transcript, line + '\n');
      const reply = JSON.parse(line);
      const key =
        reply.id === null && reply.error && pending.size === 1
          ? pending.keys().next().value
          : reply.id;
      const p = pending.get(key);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(key);
      if (reply.error) p.reject(Error(JSON.stringify(reply.error)));
      else p.resolve({ bytes, result: reply.result });
    } catch (e) {
      fail(e);
      child.kill();
    }
  });
  return {
    call(name, args, id = ++next) {
      assert(child.exitCode === null && !child.killed);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(Error(`Timeout: ${name}`));
          child.kill();
        }, 30000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name, arguments: args },
          }) + '\n',
        );
      });
    },
    async close() {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 5000);
      try {
        assert.equal(await exited, 0, stderr);
      } finally {
        clearTimeout(timer);
        lines.close();
      }
    },
  };
}
