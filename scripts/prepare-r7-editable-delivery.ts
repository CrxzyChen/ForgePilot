import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { zipSync, unzipSync, type Zippable } from 'fflate';
import { composeProject } from '../studio/project/template-composer.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { ModelResourceService } from '../studio/model/model-resource-service.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioChangeSetService } from '../studio/workspace/changesets/index.ts';

// Private handoff fixture: copy the real Copilot sources, never author a replacement prop.
// Host credentials, policy grants, sessions, caches and original output are never read/copied.
const source = resolve('work/r7-toolchain/signal-lantern');
const evidence = mkdtempSync(resolve('artifacts/r7-editable-delivery-'));
const stage = join(evidence, 'editable-project');
const relocated = join(evidence, 'relocated-project');
const sha = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex');
const fileSha = (path: string) => sha(readFileSync(path));
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'));
const identity = json(join(source, 'project.aigame.json'));
const namespace = identity.id.slice('local:'.length);
assert.equal(namespace, 'r7-signal-lantern');
composeProject({
  destination: stage,
  templateRoot: resolve('templates'),
  name: identity.name,
  namespace,
  engineVersion: identity.engine.version,
  preset: 'empty-3d',
});
const copied: Record<string, string> = {};
function copySource(path: string) {
  const input = join(source, path);
  if (!existsSync(input)) return;
  const stat = lstatSync(input);
  assert(!stat.isSymbolicLink(), `Source link refused: ${path}`);
  if (stat.isDirectory()) {
    mkdirSync(join(stage, path), { recursive: true });
    for (const name of readdirSync(input).sort()) copySource(`${path}/${name}`);
  } else {
    assert(stat.isFile(), `Non-file refused: ${path}`);
    mkdirSync(dirname(join(stage, path)), { recursive: true });
    copied[path] = fileSha(input);
    copyFileSync(input, join(stage, path));
    assert.equal(fileSha(join(stage, path)), copied[path]);
  }
}
for (const path of [
  'project.aigame.json',
  'AGENTS.md',
  '.gitignore',
  '.agents',
  'models',
  'assets',
  'scenes',
  'prefabs',
  'scripts',
  'tests',
  'replays',
  'settings',
  'build',
  'input',
  'audio',
  'capabilities',
  'docs',
])
  copySource(path);
// .ai and .codex come solely from the fresh template, not the user's configured project.
const payload: Zippable = {};
const files: Record<string, string> = {};
const emptyDirectories: string[] = [];
function pack(path = '') {
  const entries = readdirSync(join(stage, path)).sort();
  if (!entries.length && path) {
    emptyDirectories.push(`${path}/`);
    payload[`${path}/`] = [new Uint8Array(), { mtime: new Date(1980, 0, 1) }];
  }
  for (const name of entries) {
    const child = path ? `${path}/${name}` : name;
    const absolute = join(stage, child);
    assert(!lstatSync(absolute).isSymbolicLink());
    if (lstatSync(absolute).isDirectory()) pack(child);
    else {
      const bytes = readFileSync(absolute);
      files[child] = sha(bytes);
      payload[child] = [bytes, { mtime: new Date(1980, 0, 1) }];
    }
  }
}
pack();
assert(
  !Object.keys(files).some((path) => /^(\.aigame|out|\.git)\//.test(path)),
);
const bytes = zipSync(payload, { level: 6 });
assert.equal(sha(zipSync(payload, { level: 6 })), sha(bytes));
const archive = join(evidence, 'R7-Signal-Lantern-editable.zip');
writeFileSync(archive, bytes);
mkdirSync(relocated);
const extracted = unzipSync(readFileSync(archive));
assert.deepEqual(
  Object.keys(extracted).sort(),
  [...Object.keys(files), ...emptyDirectories].sort(),
);
for (const [path, content] of Object.entries(extracted)) {
  // Only exact keys from this locally created allowlisted archive can be extracted.
  if (emptyDirectories.includes(path))
    mkdirSync(join(relocated, path), { recursive: true });
  else {
    assert.equal(sha(content), files[path]);
    mkdirSync(dirname(join(relocated, path)), { recursive: true });
    writeFileSync(join(relocated, path), content);
  }
}
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(evidence, 'fresh-studio-settings'),
  engineVersion: identity.engine.version,
});
assert.equal(manager.openProject(relocated).manifest.id, identity.id);
manager.closeProject();
const player = resolve('target/debug/ai-game-player.exe');
const kernelCliPath = resolve('target/debug/kernelctl.exe');
const args = {
  path: 'models/signal-lantern.model.json',
  resourceId: 'r7-signal-lantern:model-resource/signal-lantern',
};
const resources = new ModelResourceService(relocated, player);
const before = resources.query(args);
assert.equal(before.status, 'ready', JSON.stringify(before));
const registry = new StudioCommandRegistry({
  projectRoot: relocated,
  kernelCliPath,
  playerExecutablePath: player,
});
try {
  const changes = new StudioChangeSetService({
    projectRoot: relocated,
    kernelCliPath,
    registry,
  });
  const proposal = await changes.propose({
    summary:
      'Isolated archive rebuild verification; not new Copilot authorship',
    operations: [
      {
        command: 'model.resource.publish',
        input: {
          ...args,
          expectedSourceHash: before.sourceHash,
          expectedManifestHash: before.manifestHash,
          expectedArtifactHash: before.artifactHash,
        },
      },
    ],
  });
  changes.approve(proposal.id);
  changes.apply(proposal.id);
  const after = resources.query(args);
  assert.equal(after.status, 'ready');
  assert.equal(after.artifactHash, before.artifactHash);
  assert.equal(after.sourceHash, before.sourceHash);
  assert.deepEqual(after.exportCompatibility, before.exportCompatibility);
} finally {
  registry.dispose();
}
manager.openProject(relocated);
manager.closeProject();
for (const [path, hash] of Object.entries(copied))
  assert.equal(fileSha(join(source, path)), hash);
const result = {
  schemaVersion: '1.0.0',
  result: 'passed',
  evidence,
  archive,
  zipSha256: sha(bytes),
  sourceProject: source,
  relocatedProject: relocated,
  files,
  sourceFilesCopied: Object.keys(copied).length,
  regeneratedConfiguration: [
    '.ai/* from empty template',
    '.codex/config.toml stable launcher',
  ],
  excluded: [
    'host credentials and approvals',
    '.aigame audit/cache/sessions',
    '.git',
    'out',
  ],
  originalUnchanged: true,
  byteExactExtraction: true,
  deterministicZip: true,
  projectManagerReopen: true,
  modelResourceReady: true,
  rebuiltGlbHash: before.artifactHash,
  sameMachine: true,
  independentEnvironment: false,
  desktopInteraction: 'NOT_RUN',
  license:
    'Private development test; source model license unspecified; no public redistribution grant',
  userFinalAcceptance: false,
};
writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ ...result, files: Object.keys(files).length }));
