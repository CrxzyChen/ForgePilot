/// <reference types="node" />
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { localProjectNamespace } from '../studio/project/project-schema.ts';
import { prepareNativeProject } from '../studio/compiler/native-project-loader.ts';

const out = mkdtempSync(join(resolve('artifacts'), 'project-namespace-'));
const projects = join(out, 'projects');
mkdirSync(projects);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(out, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const results = [];
const identities = new Set<string>();
for (const [index, name] of [
  '抢滩登陆 2002 · 海岸防线',
  '2002',
  '_Arena',
  '抢滩登陆',
  'Beach Head',
  'Key Run',
  'Key-Run',
  'Key Run',
].entries()) {
  try {
    const parent = join(projects, 'case-' + index);
    mkdirSync(parent);
    const project = manager.createProject({
      parentDirectory: parent,
      directoryName: 'game',
      name,
      preset: 'empty-3d',
      initializeGit: false,
    });
    // Exercise native admission, not only a second copy of the naming regexp.
    const compiled = prepareNativeProject(project.root);
    assert(compiled);
    const scene = JSON.parse(
      readFileSync(join(project.root, project.manifest.entry.scene), 'utf8'),
    );
    const namespace = localProjectNamespace(project.manifest.id);
    assert(
      !identities.has(project.manifest.id),
      'Each new game needs its own persistent ID',
    );
    identities.add(project.manifest.id);
    assert.equal(scene.id, `${namespace}:scene/main`);
    assert(
      readFileSync(join(project.root, 'AGENTS.md'), 'utf8').includes(
        '`' + namespace + ':`',
      ),
    );
    assert.equal(project.manifest.name, name, 'Display name must be preserved');
    if (name === 'Beach Head')
      assert.equal(
        namespace,
        'beach-head',
        'Existing valid namespaces must not change',
      );
    if (name.includes('2002')) assert.equal(namespace, 'game-2002');
    if (name === 'Key Run' || name === 'Key-Run')
      assert.equal(namespace, 'key-run');
    manager.closeProject();
    assert.equal(
      manager.openProject(project.root).manifest.id,
      project.manifest.id,
    );
    if (name === 'Key-Run') {
      manager.closeProject();
      const relocated = join(out, 'moved-game');
      cpSync(project.root, relocated, { recursive: true });
      writeFileSync(
        join(relocated, 'project.aigame.json'),
        JSON.stringify({ ...project.manifest, name: 'Renamed game' }, null, 2) + '\n',
      );
      assert.equal(
        manager.openProject(relocated).manifest.id,
        project.manifest.id,
      );
    }
    results.push({
      name,
      projectId: project.manifest.id,
      sceneId: scene.id,
      nativeAdmission: true,
    });
  } finally {
    manager.closeProject();
  }
}
writeFileSync(
  join(out, 'result.json'),
  JSON.stringify({ result: 'PASS', cases: results }, null, 2),
);
console.log(JSON.stringify({ result: 'PASS', out, cases: results }));
