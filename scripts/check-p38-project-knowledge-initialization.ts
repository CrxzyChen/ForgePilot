import { evidenceRun } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { composeProject } from '../studio/project/template-composer.ts';
import { usesNativeRuntime } from '../studio/compiler/native-runtime-selection.ts';
import { readInstalledSdkContract } from '../studio/capabilities/installed-sdk-contract.ts';

// Exercise the production composer with both source and relocated packaged templates.
// This is project initialization, not a substitute for a real Copilot turn.
const scratch = evidenceRun('p38-project-knowledge');
const relocated = join(scratch, 'installed-templates');
cpSync(resolve('templates'), relocated, { recursive: true });
const skills = [
  'author-static-model',
  'edit-imported-model',
  'model-art-direction',
  'refine-static-assets',
  'author-prefab-resource',
];
const records: Array<{
  preset: string;
  relocated: boolean;
  files: number;
}> = [];
function files(root: string, prefix = ''): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = `${prefix}${entry.name}`;
    return entry.isDirectory()
      ? files(join(root, entry.name), `${path}/`)
      : [path];
  });
}
function verifySceneGuides(destination: string, templateRoot: string) {
  for (const dimension of ['2d', '3d']) {
    const path = `.agents/skills/author-${dimension}-scene/SKILL.md`;
    assert.equal(
      readFileSync(join(destination, path), 'utf8'),
      readFileSync(join(templateRoot, 'base/files', path), 'utf8'),
    );
  }
}
for (const [index, templateRoot] of [
  resolve('templates'),
  relocated,
].entries()) {
  for (const preset of ['empty-3d', 'empty-2d', 'empty'] as const) {
    const destination = join(scratch, `${index}-${preset}`);
    const manifest = composeProject({
      destination,
      templateRoot,
      preset,
      name: 'Knowledge 初始化',
      namespace: 'knowledge-check',
      engineVersion: 'test',
    });
    const read = (path: string) =>
      readFileSync(join(destination, path), 'utf8');
    const agents = read('AGENTS.md');
    verifySceneGuides(destination, templateRoot);
    assert.equal(usesNativeRuntime(destination), true);
    assert(existsSync(join(destination, 'scripts/runtime.json')));
    assert.equal(
      JSON.parse(read('scripts/runtime.json')).version,
      preset === 'empty'
        ? 'game-project/8'
        : preset === 'empty-3d'
          ? 'game-project/7'
          : 'game-project/6',
    );
    for (const path of [
      'scripts/game-sdk.d.ts',
      'input/actions.json',
      '.agents/skills/author-gameplay-feature/SKILL.md',
      '.agents/skills/build-and-test-game/SKILL.md',
      '.agents/skills/author-gameplay-feature/references/physics.md',
      '.agents/skills/author-gameplay-feature/references/navigation.md',
      '.agents/skills/author-gameplay-feature/references/persistence-and-scenes.md',
      '.agents/skills/build-and-test-game/references/physics.md',
      '.agents/skills/build-and-test-game/references/project-tests.md',
      '.agents/skills/build-and-test-game/references/persistence-and-scenes.md',
    ]) {
      assert.equal(
        read(path),
        path === 'scripts/game-sdk.d.ts'
          ? readInstalledSdkContract().content
          : readFileSync(join(templateRoot, 'sdk/files', path), 'utf8'),
      );
    }
    assert(agents.includes('Knowledge 初始化 agent contract'));
    assert(agents.includes('knowledge-check:'));
    assert.equal(manifest.id, 'local:knowledge-check');
    assert(manifest.capabilities.includes('project-skills'));
    assert(read('.codex/config.toml').includes('[mcp_servers.ai-game-engine]'));
    assert(read('.codex/config.toml').includes('aigame-mcp'));
    const paths = files(destination);
    assert(!paths.includes('.agents/skills/author-stylized-head/SKILL.md'));
    assert(!agents.includes('author-stylized-head'));
    for (const path of paths.filter((path) =>
      /\.(md|json|toml|ts)$/u.test(path),
    )) {
      assert(!read(path).includes('{{'), `Unresolved template token: ${path}`);
    }
    if (preset === 'empty-3d' || preset === 'empty') {
      assert(manifest.capabilities.includes('3d'));
      for (const name of skills) {
        const path = `.agents/skills/${name}/SKILL.md`;
        assert(agents.includes(path), `Missing discovery link: ${path}`);
        assert(read(path).includes(`name: ${name}`));
        // Verify the whole shipped instruction, not a few matching keywords:
        // relocated packaging must not leave Copilot with an older skill body.
        const layer = name === 'author-prefab-resource' ? 'base' : '3d';
        assert.equal(
          read(path),
          readFileSync(join(templateRoot, layer, 'files', path), 'utf8'),
        );
      }
      // Every shipped reference must survive source and relocated composition.
      for (const path of paths.filter(
        (path) =>
          path.startsWith('.agents/skills/') && path.includes('/references/'),
      )) {
        const layer = ['sdk', '3d', 'base'].find((candidate) =>
          existsSync(join(templateRoot, candidate, 'files', path)),
        );
        assert(layer, `Missing template reference source: ${path}`);
        assert.equal(
          read(path),
          readFileSync(join(templateRoot, layer, 'files', path), 'utf8'),
        );
      }
      const modelingRoot = read('.agents/skills/author-static-model/SKILL.md');
      const modeling = [
        modelingRoot,
        ...Array.from(
          modelingRoot.matchAll(/\]\((references\/[^)]+)\)/gu),
          (match) => read(`.agents/skills/author-static-model/${match[1]}`),
        ),
      ].join('\n');
      for (const command of [
        'model.describe',
        'model.query',
        'model.preview',
        'change.propose',
        'model.observe',
        'model.build.start',
        'model.build.status',
        'model.resource.publish',
        'model.resource.bind',
        'change.propose_rollback',
      ]) {
        assert(
          modeling.includes(command),
          `Missing workflow guidance: ${command}`,
        );
      }
      const stylePath =
        '.agents/skills/model-art-direction/references/STYLE_GUIDE.md';
      assert(
        read('.agents/skills/model-art-direction/SKILL.md').includes(
          'references/STYLE_GUIDE.md',
        ),
      );
      assert(
        read(stylePath).includes('No project-specific visual style is locked'),
      );
      const templateBefore = readFileSync(
        join(templateRoot, '3d/files', stylePath),
        'utf8',
      );
      writeFileSync(
        join(destination, stylePath),
        `${read(stylePath)}\nProject palette: warm clay.\n`,
      );
      assert.equal(
        readFileSync(join(templateRoot, '3d/files', stylePath), 'utf8'),
        templateBefore,
      );
      assert(read(stylePath).includes('warm clay'));
    } else {
      assert(!paths.includes('.agents/skills/refine-static-assets/SKILL.md'));
      assert(
        !existsSync(
          join(destination, '.agents/skills/author-static-model/SKILL.md'),
        ),
      );
      assert(!agents.includes('## 3D authoring rules'));
    }
    records.push({ preset, relocated: index === 1, files: paths.length });
  }
}
const implicit = join(scratch, 'implicit-empty');
const implicitManifest = composeProject({
  destination: implicit,
  templateRoot: resolve('templates'),
  name: 'Implicit',
  namespace: 'implicit',
  engineVersion: 'test',
});
assert(implicitManifest.templates.some((t) => t.id === 'core:runtime-mixed'));
assert.equal(
  JSON.parse(readFileSync(join(implicit, 'scripts/runtime.json'), 'utf8'))
    .version,
  'game-project/8',
);
const evidence = {
  gate: 'P38 fresh project knowledge initialization',
  result: 'passed',
  records,
  realCopilotTurn: false,
  nativeMixedDefault: true,
};
writeFileSync(
  join(scratch, 'evidence.json'),
  JSON.stringify(evidence, null, 2),
);
console.log(JSON.stringify({ ...evidence, scratch }));
