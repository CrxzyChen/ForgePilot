import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

/** Execute the real stdio transport, including its public error envelope. */
export function callImportMcp<T>(
  projectRoot: string,
  name: string,
  input: Record<string, unknown>,
  options: {
    bundled?: boolean;
    threadBinding?: string;
    expectError?: boolean;
    includeObservationImages?: boolean;
    executable?: string;
    maxOutputBytes?: number;
  } = {},
): T {
  const rpc = spawnSync(
    options.executable ?? process.execPath,
    [
      resolve('scripts/test-support/mcp-stdio-proxy.mjs'),
      resolve(
        options.bundled
          ? 'dist/electron/engine-mcp/server.js'
          : 'studio/server/engine-mcp-server.ts',
      ),
      '--project',
      projectRoot,
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30000,
      maxBuffer: options.maxOutputBytes ?? 16 * 1024 * 1024,
      env: {
        ...process.env,
        AIGAME_STUDIO_THREAD_BINDING: options.threadBinding ?? '',
        AIGAME_STUDIO_ASSET_BROKER_URL: '',
        AIGAME_STUDIO_ASSET_BROKER_TOKEN: '',
        AIGAME_STUDIO_KERNEL_CLI: resolve('target/debug/kernelctl.exe'),
        AIGAME_STUDIO_GAME_RUNTIME: resolve('target/debug/ai-game-player.exe'),
        AIGAME_STUDIO_WORLD_RUNTIME: resolve('target/debug/game-runtime.exe'),
      },
      input:
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: input },
        }) + '\n',
    },
  );
  assert.equal(rpc.status, 0, rpc.stderr || String(rpc.error));
  const replies = rpc.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const reply = replies.find((item) => item.id === 1);
  assert(reply);
  assert(!reply.error, JSON.stringify(reply.error));
  assert.equal(
    Boolean(reply.result.isError),
    options.expectError ?? false,
    JSON.stringify(reply.result),
  );
  if (options.includeObservationImages && !reply.result.isError) {
    const metadata = reply.result.structuredContent;
    const images = reply.result.content.filter(
      (item: { type: string }) => item.type === 'image',
    );
    assert.equal(images.length, metadata.images.length);
    return {
      ...metadata,
      images: metadata.images.map((item: object, index: number) => ({
        ...item,
        data: images[index].data,
      })),
    } as T;
  }
  return reply.result.structuredContent as T;
}

/** Comparison includes semantic conflict/geometry data, not only tool names. */
export function checkImportMcpPreview(
  projectRoot: string,
  input: Record<string, unknown>,
  expected: unknown,
) {
  assert.deepEqual(
    callImportMcp(projectRoot, 'model.import.preview_reimport', input),
    JSON.parse(JSON.stringify(expected)),
  );
}
