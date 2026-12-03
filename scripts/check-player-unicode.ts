import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';

const evidence = mkdtempSync(resolve('artifacts/player-unicode-'));
const player = resolve('target/debug/ai-game-player.exe');
const run = (executable: string, args: string[]) => {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout;
};
const license = readFileSync(
  resolve('third-party/noto-sans-sc/OFL.txt'),
  'utf8',
);
assert.equal(run(player, ['--font-license']), license);
const snapshot = {
  protocolVersion: '3.0.0-preview.1',
  kind: 'render.snapshot',
  sessionId: 'session:unicode',
  generation: 1,
  sequence: 1,
  tick: 0,
  payload: {
    activeSceneId: 'test:scene',
    cameras: [],
    resources: [],
    lights: [],
    drawables: [
      {
        id: 'test:label',
        objectId: 'test:hud',
        space: 'ui',
        primitive: 'ui-text',
        visible: true,
        layer: 1,
        transform2d: { position: [640, 360], rotation: 0, scale: [1, 1] },
        size: [32, 32],
        tint: [1, 1, 1, 1],
        text: '旅者 生命 120/160\n补给 80 · 留下休整\n卫士 弓兵 医师 · 阵亡不可逆',
      },
    ],
  },
};
const path = join(evidence, 'unicode.snapshot.json');
writeFileSync(path, JSON.stringify(snapshot));
const frame = join(evidence, 'unicode.png');
run(player, [
  '--render-snapshot',
  path,
  '--asset-root',
  evidence,
  '--output',
  frame,
  '--width',
  '960',
  '--height',
  '540',
]);
mkdirSync(join(evidence, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: join(evidence, 'projects'),
  directoryName: 'unicode',
  name: 'Unicode package',
  preset: 'empty-3d',
  initializeGit: false,
});
const builder = new StudioGameBuildService({
  projectRoot: project.root,
  runtimeExecutablePath: player,
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
  engineVersion: '0.4.0-preview.1',
});
const report = await builder.execute('release.package');
assert.equal(
  readFileSync(join(report.outputDirectory, 'NOTO-SANS-SC-OFL.txt'), 'utf8'),
  license,
);
const packagedPlayer = join(report.outputDirectory, report.executable);
assert.equal(run(packagedPlayer, ['--font-license']), license);
const packagedFrame = join(evidence, 'packaged-unicode.png');
run(packagedPlayer, [
  '--render-snapshot',
  path,
  '--asset-root',
  evidence,
  '--output',
  packagedFrame,
  '--width',
  '960',
  '--height',
  '540',
]);
assert.deepEqual(
  readFileSync(frame),
  readFileSync(packagedFrame),
  'Standalone Player must render identical CJK pixels',
);
console.log(
  JSON.stringify({
    result: 'passed',
    evidence,
    frame,
    package: report.outputDirectory,
  }),
);
