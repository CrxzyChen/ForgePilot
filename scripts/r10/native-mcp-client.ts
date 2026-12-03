import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';

/** Keep stdin open while async proposal previews are running. EOF is cancellation. */
export function nativeMcpClient(
  projectRoot: string,
  bridge?: { url: string; token: string },
  executable = process.execPath,
  launch?: { command: string; args: string[]; env: Record<string, string> },
) {
  const child = spawn(
    launch?.command ?? executable,
    launch?.args ?? [
      resolve('studio/server/engine-mcp-server.ts'),
      '--project',
      projectRoot,
    ],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      ...(launch ? { cwd: projectRoot } : {}),
      env: {
        ...process.env,
        AIGAME_STUDIO_THREAD_BINDING: '',
        AIGAME_STUDIO_ASSET_BROKER_URL: bridge?.url ?? '',
        AIGAME_STUDIO_ASSET_BROKER_TOKEN: bridge?.token ?? '',
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
        AIGAME_STUDIO_GAME_RUNTIME: resolve('target/debug/ai-game-player.exe'),
        ...launch?.env,
      },
    },
  );
  let next = 0,
    stderr = '',
    bytes = 0;
  const pending = new Map<
    number,
    {
      resolve: (v: unknown) => void;
      reject: (e: unknown) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const fail = (error: unknown) => {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    pending.clear();
  };
  child.on('error', fail);
  child.stdin.on('error', fail);
  child.stderr.on('data', (chunk) => {
    stderr = (stderr + chunk.toString()).slice(-65536);
  });
  const exited = new Promise<number | null>((resolve) =>
    child.once('close', (code) => {
      fail(Error(`MCP exited ${code}: ${stderr}`));
      resolve(code);
    }),
  );
  child.stdout.on('data', (chunk) => {
    bytes += chunk.length;
    if (bytes > 16 * 1024 * 1024) {
      fail(Error('MCP response budget exceeded'));
      child.kill();
    }
  });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      const reply = JSON.parse(line),
        p = pending.get(reply.id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.delete(reply.id);
      if (reply.error) p.reject(Error(JSON.stringify(reply.error)));
      else p.resolve(reply.result);
    } catch (error) {
      fail(error);
      child.kill();
    }
  });
  return {
    async listTools(): Promise<{
      tools: Array<{
        name: string;
        description: string;
        inputSchema: Record<string, unknown>;
      }>;
    }> {
      assert(child.exitCode === null && !child.killed, 'MCP client is closed');
      const id = ++next;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(Error('MCP tools/list timeout'));
          child.kill();
        }, 30000);
        pending.set(id, {
          resolve: (v) =>
            resolve(
              v as {
                tools: Array<{
                  name: string;
                  inputSchema: Record<string, unknown>;
                  description: string;
                }>;
              },
            ),
          reject,
          timer,
        });
        child.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list' }) + '\n',
        );
      });
    },
    async call<T>(
      name: string,
      input: Record<string, unknown>,
      expectError = false,
    ): Promise<T> {
      assert(child.exitCode === null && !child.killed, 'MCP client is closed');
      const id = ++next;
      const result = (await new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(Error(`MCP timeout: ${name}`));
          child.kill();
        }, 30000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name, arguments: input },
          }) + '\n',
        );
      })) as { isError?: boolean; structuredContent: T };
      assert.equal(
        Boolean(result.isError),
        expectError,
        JSON.stringify(result),
      );
      return result.structuredContent;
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
