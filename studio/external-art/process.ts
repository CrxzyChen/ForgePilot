import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ProjectError } from '../contracts/project.ts';

/** One owned child, bounded diagnostics, no shell or renderer-supplied arguments. */
export function runBoundedArtProcess(input: {
  executable: string;
  args: string[];
  cwd: string;
  signal: AbortSignal;
  timeoutMs: number;
  onLog?: (text: string) => void;
}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    if (input.signal.aborted) {
      reject(
        new ProjectError('EXTERNAL_ART_CANCELLED', '外部美术任务已取消。'),
      );
      return;
    }
    const resources = join(input.cwd, 'blender-user');
    const environment: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(environment))
      if (key.startsWith('AIGAME_') || key === 'ELECTRON_RUN_AS_NODE')
        delete environment[key];
    for (const directory of ['config', 'scripts', 'datafiles', 'extensions'])
      mkdirSync(join(resources, directory), { recursive: true });
    const child = spawn(input.executable, input.args, {
      cwd: input.cwd,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...environment,
        // External authoring must not inherit Studio's broker or Electron runtime contract.
        ELECTRON_RUN_AS_NODE: undefined,
        AIGAME_STUDIO_ASSET_BROKER_TOKEN: undefined,
        AIGAME_STUDIO_ASSET_BROKER_URL: undefined,
        PYTHONNOUSERSITE: '1',
        BLENDER_USER_RESOURCES: resources,
        BLENDER_USER_CONFIG: join(resources, 'config'),
        BLENDER_USER_SCRIPTS: join(resources, 'scripts'),
        BLENDER_USER_DATAFILES: join(resources, 'datafiles'),
        BLENDER_USER_EXTENSIONS: join(resources, 'extensions'),
      },
    });
    let stdout = '',
      stderr = '',
      failure: ProjectError | null = null;
    const limit = 256 * 1024;
    const stop = (error: ProjectError) => {
      failure ??= error;
      child.kill();
    };
    const abort = () =>
      stop(new ProjectError('EXTERNAL_ART_CANCELLED', '外部美术任务已取消。'));
    input.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(
      () =>
        stop(
          new ProjectError(
            'EXTERNAL_ART_TIMEOUT',
            '外部美术任务超过限定执行时间，已停止。',
          ),
        ),
      input.timeoutMs,
    );
    const append = (kind: 'stdout' | 'stderr', chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (kind === 'stdout') stdout = (stdout + text).slice(-limit);
      else stderr = (stderr + text).slice(-limit);
      input.onLog?.(text.slice(-4096));
    };
    child.stdout.on('data', (chunk) => append('stdout', chunk));
    child.stderr.on('data', (chunk) => append('stderr', chunk));
    const clean = () => {
      clearTimeout(timer);
      input.signal.removeEventListener('abort', abort);
    };
    child.once('error', (error) => {
      clean();
      reject(
        new ProjectError(
          'EXTERNAL_ART_START_FAILED',
          `无法启动 Blender：${error.message}`,
        ),
      );
    });
    child.once('close', (code) => {
      clean();
      if (failure) reject(failure);
      else if (code !== 0)
        reject(
          new ProjectError(
            'EXTERNAL_ART_PROCESS_FAILED',
            `Blender 任务退出（${code ?? 'signal'}）：${(stderr || stdout).slice(-2000)}`,
          ),
        );
      else resolve({ stdout, stderr });
    });
  });
}
