import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { animationDeliveryClosure } from '../studio/animation/animation-delivery-closure.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';

const output = mkdtempSync(resolve('artifacts/p52-animation-package-'));
const root = join(output, 'project');
const expressionDemo = process.argv.includes('--expressions');
const cameraNumber = (flag: string, fallback: number) => {
  const index = process.argv.indexOf(flag);
  const value = index < 0 ? fallback : Number(process.argv[index + 1]);
  assert(Number.isFinite(value), `Invalid ${flag}`);
  return value;
};
cpSync(JSON.parse(readFileSync(process.argv[2], 'utf8')).root, root, {
  recursive: true,
  filter: (p) =>
    !p.split(/[\\/]/).some((s) => ['.aigame', '.git', 'out'].includes(s)),
});
if (process.argv.includes('--framed')) {
  const manifestPath = join(root, 'project.aigame.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const scenePath = join(root, manifest.entry.scene);
  const scene = JSON.parse(readFileSync(scenePath, 'utf8')) as SceneDocument;
  if (expressionDemo) {
    const actor = scene.objects.find((object) =>
      object.components.some(
        (component) =>
          component.type === 'render:mesh3d' && component.data.animation,
      ),
    );
    assert(actor, 'Expression demo requires an animated object');
    const mesh = actor.components.find(
      (component) => component.type === 'render:mesh3d',
    );
    assert(mesh);
    type DemoBinding = {
      sourcePath: string;
      state: { clipId: string; instanceId: string; loop: boolean };
    };
    const binding = mesh.data.animation as DemoBinding;
    const source = JSON.parse(
      readFileSync(join(root, binding.sourcePath), 'utf8'),
    ) as { clips: { id: string; name?: string }[] };
    assert.equal(
      source.clips.length,
      3,
      'Expected the original three-expression head',
    );
    scene.objects = scene.objects.filter((object) => object !== actor);
    source.clips.forEach((clip, index) => {
      const copy = structuredClone(actor);
      copy.id = `object:expression-demo-${index}`;
      copy.name = clip.name ?? clip.id;
      copy.order = index;
      for (const component of copy.components) {
        component.id = `${component.id}-demo-${index}`;
        if (component.type === 'core:transform3d')
          (component.data.position as { x: number }).x = (index - 1) * 1.5;
        if (component.type === 'render:mesh3d') {
          const animation = component.data.animation as DemoBinding;
          animation.state.clipId = clip.id;
          animation.state.instanceId = `animation-instance:expression-demo-${index}`;
          animation.state.loop = true;
        }
      }
      scene.objects.push(copy);
    });
  }
  for (const [id, position, rotation, component] of [
    [
      'camera',
      {
        x: 0,
        y: cameraNumber('--camera-y', expressionDemo ? -0.12 : 0.4),
        z: cameraNumber('--camera-z', expressionDemo ? 5 : 4),
      },
      { x: 0, y: 0, z: 0 },
      {
        type: 'render:camera3d',
        data: {
          primary: true,
          fieldOfView: 45,
          near: 0.01,
          far: 100,
          clearColor: '#18212c',
        },
      },
    ],
    [
      'light',
      { x: 0, y: 0, z: 0 },
      { x: 65, y: 0, z: 0 },
      {
        type: 'render:directional-light',
        data: { color: '#ffffff', intensity: 4, ambientIntensity: 0.5 },
      },
    ],
  ] as const)
    scene.objects.push({
      id: `object:delivery-${id}`,
      name: `Delivery ${id}`,
      enabled: true,
      visible: true,
      locked: false,
      parentId: null,
      order: scene.objects.length,
      components: [
        {
          id: `component:delivery-${id}-transform`,
          type: 'core:transform3d',
          enabled: true,
          data: { position, rotation, scale: { x: 1, y: 1, z: 1 } },
        },
        { id: `component:delivery-${id}`, enabled: true, ...component },
      ],
    });
  manifest.capabilities = [
    ...new Set([
      ...manifest.capabilities,
      '3d',
      'perspective-camera',
      'primitive-mesh',
    ]),
  ];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  writeFileSync(scenePath, JSON.stringify(scene, null, 2));
}
const playerFlag = process.argv.indexOf('--player');
const runtimeExecutablePath = resolve(
  playerFlag < 0
    ? 'target/debug/ai-game-player.exe'
    : process.argv[playerFlag + 1],
);
const service = new StudioGameBuildService({
  projectRoot: root,
  runtimeExecutablePath,
  engineVersion: '0.4.0-preview.1',
});
const report = await service.build('development');
const game = join(report.outputDirectory, 'game');
const payload = JSON.parse(
  readFileSync(join(game, 'player-package.json'), 'utf8'),
);
const compatibility = JSON.parse(
  readFileSync(
    join(report.outputDirectory, 'ANIMATION-EXPORT-COMPATIBILITY.json'),
    'utf8',
  ),
);
for (const file of compatibility.files) {
  const bytes = readFileSync(join(game, file.path));
  assert.equal(bytes.length, file.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256);
}
const rebuilt = animationDeliveryClosure(
  game,
  [
    ...Object.values(payload.scenes),
    ...Object.values(payload.prefabs),
  ] as SceneDocument[],
  runtimeExecutablePath,
);
assert.deepEqual(rebuilt.files, compatibility.files);
assert.deepEqual(rebuilt.bindings, compatibility.bindings);
assert.equal(compatibility.externalGlb.animationIncluded, false);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      root,
      report,
      runtimeExecutablePath,
      expressionDemo,
      packageDependenciesRebuilt: true,
      exportReportHashesExact: true,
      standaloneLaunch: 'NOT_RUN',
      ownerAcceptance: 'NOT_RUN',
      published: false,
    },
    null,
    2,
  ),
);
console.log(
  `PASS isolated development package animation dependency reconstruction and export report: ${output}`,
);
