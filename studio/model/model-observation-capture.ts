import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelObservationViews } from './model-observation-views.ts';
import { ModelDocumentError } from '../contracts/model-error.ts';

const failure = (code: string, message: string) =>
  new ModelDocumentError(code, '', message);

function render(
  executable: string,
  args: string[],
  signal?: AbortSignal,
  onStarted?: () => void,
) {
  if (signal?.aborted)
    throw failure('MODEL_OBSERVATION_CANCELLED', 'Observation cancelled.');
  return new Promise<void>((resolve, reject) => {
    const child = spawn(executable, args, {
      windowsHide: true,
      signal,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        NODE_ENV: 'production',
        SystemRoot: process.env.SystemRoot,
        WINDIR: process.env.WINDIR,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
      },
    });
    let outputBytes = 0;
    let problem: Error | undefined;
    let cause = 'process-exit';
    const timeout = setTimeout(() => {
      cause = 'timeout';
      child.kill();
    }, 30_000);
    child.once('spawn', () => {
      try {
        onStarted?.();
      } catch (error) {
        cause = 'progress-callback';
        problem = error instanceof Error ? error : new Error(String(error));
        child.kill();
      }
    });
    const collect = (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > 64 * 1024) {
        cause = 'output-budget';
        problem = failure(
          'MODEL_OBSERVATION_OUTPUT_BUDGET',
          'Renderer diagnostic output exceeded budget.',
        );
        child.kill();
      }
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.once('error', (error) => {
      problem = error;
      const code = (error as NodeJS.ErrnoException).code;
      cause =
        code && /^[A-Z0-9_]+$/u.test(code) ? `spawn-${code}` : 'spawn-error';
    });
    // Settle only after close: cancellation must not leave a writer racing scratch cleanup.
    child.once('close', (code, terminationSignal) => {
      clearTimeout(timeout);
      if (signal?.aborted)
        reject(
          failure('MODEL_OBSERVATION_CANCELLED', 'Observation cancelled.'),
        );
      else if (problem || code !== 0)
        reject(
          failure(
            'MODEL_OBSERVATION_RENDER_FAILED',
            `Native observation failed (cause=${cause}, exit=${code ?? 'none'}, signal=${terminationSignal ?? 'none'}). Renderer output is withheld.`,
          ),
        );
      else resolve();
    });
  });
}

/** Private scratch only; returns image bytes, never publishes source or resource files. */
type CaptureInput = {
  executable: string;
  glb: Buffer;
  views: ReturnType<typeof modelObservationViews>;
  verifyCurrent: () => void | Promise<void>;
  signal?: AbortSignal;
  onProgress?: (event: {
    phase: 'rendering';
    view: ReturnType<typeof modelObservationViews>[number]['view'];
  }) => void;
};
let activeCaptures = 0;
export async function captureModelObservation(input: CaptureInput) {
  if (activeCaptures >= 2)
    throw failure(
      'MODEL_OBSERVATION_BUSY',
      'Two model observations are already active.',
    );
  activeCaptures++;
  try {
    return await capture(input);
  } finally {
    activeCaptures--;
  }
}

async function capture(input: CaptureInput) {
  const check = async () => {
    if (input.signal?.aborted)
      throw failure('MODEL_OBSERVATION_CANCELLED', 'Observation cancelled.');
    await input.verifyCurrent();
  };
  await check();
  const assetHash = createHash('sha256').update(input.glb).digest('hex');
  if (
    !input.glb.length ||
    input.glb.length > 128 * 1024 * 1024 ||
    input.views.length < 1 ||
    input.views.length > 5 ||
    new Set(input.views.map((view) => view.view)).size !== input.views.length ||
    input.views.some(
      (view) =>
        view.assetHash !== assetHash ||
        view.snapshot.payload.resources.some(
          (asset) => asset.projectPath !== 'model.glb',
        ),
    )
  )
    throw failure(
      'MODEL_OBSERVATION_INPUT',
      'Expected three views bound to the same bounded model candidate.',
    );
  const scratch = await mkdtemp(
    join(tmpdir(), 'forgepilot-model-observation-'),
  );
  try {
    await writeFile(join(scratch, 'model.glb'), input.glb);
    const images = [];
    for (const view of input.views) {
      await check();
      const snapshotPath = join(scratch, 'snapshot.json');
      const imagePath = join(scratch, 'frame.png');
      await writeFile(snapshotPath, JSON.stringify(view.snapshot));
      await render(
        input.executable,
        [
          '--render-snapshot',
          snapshotPath,
          '--asset-root',
          scratch,
          '--output',
          imagePath,
          '--width',
          String(view.viewport[0]),
          '--height',
          String(view.viewport[1]),
        ],
        input.signal,
        () => input.onProgress?.({ phase: 'rendering', view: view.view }),
      );
      await check();
      if ((await stat(imagePath)).size > 20 * 1024 * 1024)
        throw failure(
          'MODEL_OBSERVATION_IMAGE_BUDGET',
          'Observation image exceeded budget.',
        );
      const bytes = await readFile(imagePath);
      if (
        bytes.length < 33 ||
        bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
        bytes.readUInt32BE(16) !== view.viewport[0] ||
        bytes.readUInt32BE(20) !== view.viewport[1]
      )
        throw failure(
          'MODEL_OBSERVATION_IMAGE_INVALID',
          'Renderer did not return the requested PNG dimensions.',
        );
      const { snapshot: _snapshot, ...binding } = view;
      images.push({
        ...binding,
        mimeType: 'image/png' as const,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        data: bytes.toString('base64'),
      });
    }
    await check();
    return { version: '1.0.0', images };
  } finally {
    // This exact directory was allocated above and is never a caller-supplied project path.
    await rm(scratch, { recursive: true, force: true });
  }
}
