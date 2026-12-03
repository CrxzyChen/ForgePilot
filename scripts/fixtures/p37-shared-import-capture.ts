import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readRgbaCapture } from './read-rgba-capture.ts';

/** Actual native window/GPU capture, independent of the windowless observation entry point. */
export function captureSharedImport(input: {
  directory: string;
  executable: string;
  output: string;
  spacing: number;
  cameraDepth: number;
}) {
  const result = spawnSync(
    join(input.directory, input.executable),
    [
      '--package',
      join(input.directory, 'game/player-package.json'),
      '--smoke',
      '1',
      '--smoke-tick',
      '1',
      '--smoke-capture',
      input.output,
    ],
    {
      cwd: input.directory,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 45000,
    },
  );
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.renderer, 'wgpu-surface');
  assert.equal(report.capturedGpuFrame, true);
  assert.equal(report.framesPresented, 1);
  assert.equal(
    report.ticksExecuted,
    1,
    'Compare the same authoritative tick, not different wall-clock states.',
  );
  const frame = readRgbaCapture(input.output);
  const step =
    (input.spacing * frame.height) /
    (2 * input.cameraDepth * Math.tan(Math.PI / 8));
  const boundaries = [
    0,
    Math.round(frame.width / 2 - step / 2),
    Math.round(frame.width / 2 + step / 2),
    frame.width,
  ];
  const bands = [];
  for (let index = 0; index < 3; index++) {
    const digest = createHash('sha256');
    let foreground = 0;
    for (let y = 0; y < frame.height; y++) {
      const start = (y * frame.width + boundaries[index]) * 4,
        end = (y * frame.width + boundaries[index + 1]) * 4;
      digest.update(frame.pixels.subarray(start, end));
      for (let pixel = start; pixel < end; pixel += 4)
        if (
          frame.pixels[pixel] !== frame.pixels[0] ||
          frame.pixels[pixel + 1] !== frame.pixels[1] ||
          frame.pixels[pixel + 2] !== frame.pixels[2]
        )
          foreground++;
    }
    assert(
      foreground > 100,
      `Model ${index} must be visible, not an empty band.`,
    );
    bands.push({
      sha256: digest.digest('hex'),
      foreground,
      left: boundaries[index],
      right: boundaries[index + 1],
    });
  }
  return {
    path: input.output,
    width: frame.width,
    height: frame.height,
    tick: report.ticksExecuted,
    bands,
  };
}
