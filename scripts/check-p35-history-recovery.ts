import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';

const scratch = mkdtempSync(join(tmpdir(), 'forgepilot-history-recovery-'));
mkdirSync(join(scratch, 'projects'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(scratch, 'settings'),
  engineVersion: '0.4.0-preview.1',
});
const moduleUrl = pathToFileURL(
  resolve('studio/workspace/studio-command-registry.ts'),
).href;
const recipe = (name: string) =>
  JSON.stringify({
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: `model:${name}`,
    name,
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:default', name: 'Default', baseColor: [1, 1, 1, 1] },
    ],
    parts: [],
  });
const cases = [];
for (const operation of ['undo', 'redo'])
  for (const stop of ['first-file', 'applied-journal']) {
    const { root } = manager.createProject({
      parentDirectory: join(scratch, 'projects'),
      directoryName: `${operation}-${stop}`,
      name: 'History recovery',
      preset: 'empty-3d',
      initializeGit: false,
    });
    const options = {
      projectRoot: root,
      kernelCliPath: resolve('target/debug/kernelctl.exe'),
    };
    const paths = ['models/first.model.json', 'models/second.model.json'];
    const sources = paths.map((_, index) => recipe(`part${index}`));
    const registry = new StudioCommandRegistry(options);
    registry.applyApprovedFiles(
      'two model files',
      paths.map((path, index) => ({
        path,
        content: Buffer.from(sources[index]),
      })),
    );
    if (operation === 'redo') registry.execute('history.undo');
    registry.dispose();
    const target = join(root, paths[0]);
    const journal = join(
      root,
      '.aigame/local/pending-workspace-transaction.json',
    );
    // Fault injection exists only in this child process. No production crash switch.
    const script = `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module'; import {StudioCommandRegistry} from ${JSON.stringify(moduleUrl)};
    const remove=fs.rmSync, rename=fs.renameSync;
    fs.rmSync=function(path,...args){const result=remove(path,...args);if(${JSON.stringify(stop)}==='first-file' && path===${JSON.stringify(target)})process.exit(0);return result};
    fs.renameSync=function(from,to,...args){const result=rename(from,to,...args);if((${JSON.stringify(stop)}==='first-file' && to===${JSON.stringify(target)}) || (${JSON.stringify(stop)}==='applied-journal' && to===${JSON.stringify(journal)} && JSON.parse(fs.readFileSync(to,'utf8')).phase==='applied'))process.exit(0);return result};
    syncBuiltinESMExports();const registry=new StudioCommandRegistry(${JSON.stringify(options)});registry.execute(${JSON.stringify(`history.${operation}`)});process.exit(2);`;
    const child = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 },
    );
    assert.equal(child.status, 0, child.stderr);
    assert.equal(
      existsSync(journal),
      true,
      'Interrupted history operation must retain a journal',
    );
    if (operation === 'undo' && stop === 'first-file') {
      writeFileSync(target, 'external edit');
      assert.throws(() => new StudioCommandRegistry(options), {
        code: 'WORKSPACE_RECOVERY_CONFLICT',
      });
      assert.equal(readFileSync(target, 'utf8'), 'external edit');
      assert.equal(existsSync(journal), true);
      writeFileSync(target, sources[0]);
    }
    const reopened = new StudioCommandRegistry(options);
    const committed = stop === 'applied-journal';
    const filesPresent = operation === 'undo' ? !committed : committed;
    paths.forEach((path, index) => {
      assert.equal(existsSync(join(root, path)), filesPresent);
      if (filesPresent)
        assert.equal(readFileSync(join(root, path), 'utf8'), sources[index]);
    });
    const history = JSON.parse(
      readFileSync(join(root, '.aigame/local/workspace-history.json'), 'utf8'),
    );
    assert.equal(history.cursor, filesPresent ? 1 : 0);
    assert.equal(
      history.entries.length,
      1,
      'Recovery must not append undo/redo as new history entries',
    );
    assert.equal(existsSync(journal), false);
    reopened.execute(filesPresent ? 'history.undo' : 'history.redo');
    paths.forEach((path) =>
      assert.equal(existsSync(join(root, path)), !filesPresent),
    );
    reopened.dispose();
    manager.closeProject();
    cases.push({ operation, stop, recovered: true, historyConsistent: true });
  }
console.log(
  JSON.stringify({
    gate: 'P35 multi-file history crash recovery',
    cases,
    externalEditPreserved: true,
    result: 'passed',
  }),
);
