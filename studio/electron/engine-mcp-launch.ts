import { existsSync } from 'node:fs';
import { join } from 'node:path';

function engineMcpProcess(applicationRoot: string, runtime: string, bin: string) {
  const binary = (name: string) =>
    join(bin, process.platform === 'win32' ? `${name}.exe` : name);
  return {
    command: binary('aigame-mcp'),
    env: {
      AIGAME_STUDIO_NODE_RUNTIME: runtime,
      AIGAME_STUDIO_ENGINE_MCP_SERVER: join(
        applicationRoot,
        'dist',
        'electron',
        'engine-mcp',
        'server.js',
      ),
      AIGAME_STUDIO_KERNEL_CLI: binary('kernelctl'),
      AIGAME_STUDIO_GAME_RUNTIME: binary('ai-game-player'),
      AIGAME_STUDIO_WORLD_RUNTIME: binary('game-runtime'),
      AIGAME_STUDIO_UI_FONT: join(
        applicationRoot,
        'third-party',
        'ai-game-sans-sc',
        'AIGameSansSC.ttf',
      ),
    },
  };
}

export function engineMcpDoctorOptions(applicationRoot: string, runtime: string, bin: string) {
  const launch = engineMcpProcess(applicationRoot, runtime, bin);
  return {
    engineMcpPath: launch.command,
    engineMcpEnvironment: { ...process.env, ...launch.env },
  };
}

/** Shared launch contract for Codex and the isolated product integration gate.
 * The environment contains credentials: never publish it to renderer or logs. */
export function engineMcpLaunch(
  applicationRoot: string,
  runtime: string,
  binding: string,
  connection: { url: string; token: string } | null,
) {
  const bin = existsSync(join(applicationRoot, 'bin'))
    ? join(applicationRoot, 'bin')
    : join(applicationRoot, 'target', 'debug');
  const launch = engineMcpProcess(applicationRoot, runtime, bin);
  return {
    default_tools_approval_mode: 'auto',
    command: launch.command,
    args: ['--project', '.'],
    env: {
      ...launch.env,
      AIGAME_STUDIO_THREAD_BINDING: binding,
      ...(connection
        ? {
            AIGAME_STUDIO_ASSET_BROKER_URL: connection.url,
            AIGAME_STUDIO_ASSET_BROKER_TOKEN: connection.token,
          }
        : {}),
    },
  };
}
