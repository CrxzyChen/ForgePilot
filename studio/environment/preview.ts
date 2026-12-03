import type { EnvironmentPreview } from '../contracts/environment-preset.ts';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnvironmentPreset } from './preset.ts';
import { fail, json } from '../asset-library/files.ts';
import { ProjectError } from '../contracts/project.ts';

/** Runs only in the bounded import-preview worker; never blocks the window thread. */
export async function previewEnvironment(
  value: unknown,
  executable: string,
  signal?: AbortSignal,
): Promise<EnvironmentPreview> {
  const preset = parseEnvironmentPreset(value),
    scratch = mkdtempSync(join(tmpdir(), 'aigame-environment-'));
  try {
    if (signal?.aborted)
      fail('环境预览已取消。', 'ENVIRONMENT_PREVIEW_CANCELLED');
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(
        executable,
        ['--preview-environment-stdin', '--output', scratch],
        { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
      );
      let bytes = 0,
        output = '',
        problem: Error | undefined;
      const stop = (code: string, message: string) => {
        problem ??= new ProjectError(code, message);
        child.kill();
      };
      const abort = () =>
        stop('ENVIRONMENT_PREVIEW_CANCELLED', '环境预览已取消。');
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(
        () => stop('ENVIRONMENT_PREVIEW_TIMEOUT', '环境预览超过30秒。'),
        30000,
      );
      const collect = (chunk: Buffer, main: boolean) => {
        bytes += chunk.length;
        if (bytes > 1024 * 1024)
          stop('ENVIRONMENT_PREVIEW_OUTPUT_LIMIT', '环境预览输出超过预算。');
        else if (main) output += chunk.toString('utf8');
      };
      child.stdout.on('data', (chunk) => collect(chunk, true));
      child.stderr.on('data', (chunk) => collect(chunk, false));
      child.on('error', (e) => {
        problem ??= new ProjectError('ENVIRONMENT_PREVIEW_FAILED', e.message);
      });
      child.stdin.on('error', (e) => {
        problem ??= new ProjectError('ENVIRONMENT_PREVIEW_FAILED', e.message);
      });
      child.stdin.end(json(preset));
      child.once('close', (code) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (problem || code !== 0)
          reject(
            problem ??
              new ProjectError(
                'ENVIRONMENT_PREVIEW_FAILED',
                '原生环境预览退出：' + code,
              ),
          );
        else resolve(output);
      });
    });
    const report = JSON.parse(stdout);
    if (
      report.version !== 'environment-preview/1' ||
      report.samples?.length !== 4
    )
      fail('原生环境预览协议不符。');
    const samples = report.samples.map(
      (sample: { tick: number; hour: number; file: string }, index: number) => {
        if (
          sample.file !== `phase-${index}.png` ||
          !Number.isSafeInteger(sample.tick) ||
          !Number.isFinite(sample.hour)
        )
          fail('原生环境预览样本无效。');
        const path = join(scratch, sample.file);
        if (statSync(path).size > 2 * 1024 * 1024) fail('环境预览图超过预算。');
        return {
          tick: sample.tick,
          hour: sample.hour,
          dataUrl:
            'data:image/png;base64,' + readFileSync(path).toString('base64'),
        };
      },
    );
    return {
      kind: 'environment' as const,
      preset,
      samples: samples as Array<{
        tick: number;
        hour: number;
        dataUrl: string;
      }>,
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
