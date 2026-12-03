import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { changeSetResourceMime, isImportedAnimationSourceReviewPath } from '../../contracts/changeset-resource-review.ts';
import { projectTrashPath, reviewedSourcePath } from '../../contracts/project-trash.ts';
import { composeProject } from '../../project/template-composer.ts';
import { StudioCommandRegistry } from '../studio-command-registry.ts';
import { StudioChangeSetService } from './index.ts';

await test('trash copies follow selected operations and the exact bytes at each deletion', async () => {
  const root = mkdtempSync(join(tmpdir(), 'changeset-trash-'));
  composeProject({ destination: root, templateRoot: resolve('templates'), name: 'Trash edits',
    namespace: 'trash-test', engineVersion: '0.4.0-preview.1', preset: 'empty-2d' });
  const kernelCliPath = resolve('target/debug', process.platform === 'win32' ? 'kernelctl.exe' : 'kernelctl');
  const registry = new StudioCommandRegistry({ projectRoot: root, kernelCliPath });
  const changes = new StudioChangeSetService({ projectRoot: root, kernelCliPath, registry });
  const path = '制作笔记.json';
  const create = (value: number) => ({ command: 'project.file.create', input: { path, content: JSON.stringify({value}) } });
  const trash = { command: 'project.file.trash', input: {path} };
  try {
    const change = await changes.propose({ summary: 'Archive two revisions', operations: [create(1), trash, create(2), trash] });
    const [first, second] = change.files.map(file => join(root, file.path));
    assert.equal(change.files.length, 2);
    assert.notEqual(first, second);
    assert(!existsSync(first) && !existsSync(second));
    changes.approve(change.id);
    mkdirSync(dirname(second), {recursive: true});
    writeFileSync(second, 'occupied');
    assert.throws(() => changes.apply(change.id), {code: 'CHANGESET_FILE_CONFLICT'});
    assert(!existsSync(first));
    assert.equal(readFileSync(second, 'utf8'), 'occupied');
    unlinkSync(second);
    changes.apply(change.id);
    assert.deepEqual([first, second].map(file => JSON.parse(readFileSync(file,'utf8')).value), [1,2]);
    assert(!existsSync(join(root,path)));
    changes.rollback(change.id);
    assert(!existsSync(first) && !existsSync(second));

    registry.execute('project.file.create', {path, content: '{"value":0}'});
    const baseHash = registry.readText(path).hash;
    const edit = {command:'project.file.write', input:{path, content:'{"value":1}', baseHash}};
    const dependent = await changes.propose({summary:'Save revision then archive', operations:[edit,trash]});
    assert.throws(() => changes.approve(dependent.id, [dependent.operations[1].id]), {code:'CHANGESET_PREVIEW_CHANGED'});
    assert.equal(registry.readText(path).hash,baseHash);
    const selected = changes.approve(dependent.id,[dependent.operations[0].id]);
    assert.deepEqual(selected.files.map(f => f.path),[path]);
    changes.apply(dependent.id);
    changes.rollback(dependent.id);
    assert.equal(registry.readText(path).hash,baseHash);
  } finally { registry.dispose(); }
});

await test('binary trash copies retain the original decoder and model admission', () => {
  const id = '1234567890abcdef'.repeat(2);
  for (const path of ['assets/纹~理%7E%25__1.wav','models/imports/animation-' + id + '/source.glb']) {
    const archive = projectTrashPath(path,id);
    assert.equal(reviewedSourcePath(archive),path);
    assert.equal(changeSetResourceMime(archive),changeSetResourceMime(path));
    assert.equal(isImportedAnimationSourceReviewPath(archive),isImportedAnimationSourceReviewPath(path));
  }
});
