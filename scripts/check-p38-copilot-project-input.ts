import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { prepareCopilotProjectInput } from '../studio/electron/copilot-project-input.ts';

const base = temporaryFixture('p38-input');
const root = join(base, 'project');
await mkdir(root);
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
  'base64',
);
await writeFile(join(root, 'image.png'), png);
await writeFile(join(root, 'script.ts'), 'export const answer = 42;');
await writeFile(join(root, 'fake.png'), 'not an image');
await writeFile(join(root, 'large.png'), Buffer.alloc(16 * 1024 * 1024 + 1));
const model = { inputModalities: ['text', 'image'] };
// Transport-size boundary, not a claim that padded test bytes are decoded art.
const boundary = Buffer.alloc(16 * 1024 * 1024);
png.copy(boundary);
await writeFile(join(root, 'boundary.png'), boundary);
const bounded = await prepareCopilotProjectInput(
  root,
  'Size boundary',
  [{ kind: 'image', path: 'boundary.png' }],
  model,
);
assert(bounded.input[1].type === 'image');
assert.deepEqual(
  Buffer.from(bounded.input[1].url.split(',')[1], 'base64'),
  boundary,
);
await assert.rejects(
  prepareCopilotProjectInput(
    root,
    'Total boundary',
    [
      { kind: 'image', path: 'boundary.png' },
      { kind: 'image', path: 'boundary.png' },
    ],
    model,
  ),
  /20 MiB/,
);
const selected = [{ kind: 'image' as const, path: 'image.png' }];
const pending = prepareCopilotProjectInput(
  root,
  'Describe this image',
  selected,
  model,
);
selected[0]!.path = 'fake.png';
const snapshot = await pending;
assert.equal(snapshot.input[1]!.type, 'image');
assert.equal(snapshot.attachments[0]!.path, 'image.png');
assert.match(snapshot.attachments[0]!.sha256!, /^[a-f0-9]{64}$/);
const image = snapshot.input[1]!;
assert.ok(image.type === 'image');
assert.deepEqual(Buffer.from(image.url.split(',')[1]!, 'base64'), png);
await writeFile(join(root, 'image.png'), 'changed after submission');
assert.deepEqual(Buffer.from(image.url.split(',')[1]!, 'base64'), png);
const reference = await prepareCopilotProjectInput(
  root,
  'Review',
  [{ kind: 'reference', path: 'script.ts' }],
  { inputModalities: ['text'] },
);
assert.equal(reference.attachments[0]!.sha256, null);
assert.ok(reference.input.every((item) => item.type === 'text'));
assert.ok(!JSON.stringify(reference.input).includes('answer = 42'));
for (const path of [
  '../outside.png',
  '/outside.png',
  'C:\\outside.png',
  'image.png:stream',
  'fake.png',
  'large.png',
  'missing.png',
]) {
  await assert.rejects(
    prepareCopilotProjectInput(
      root,
      'Inspect',
      [{ kind: 'image', path }],
      model,
    ),
  );
}
await assert.rejects(
  prepareCopilotProjectInput(
    root,
    'Inspect',
    [{ kind: 'image', path: 'fake.png' }],
    { inputModalities: ['text'] },
  ),
  /不支持 image/,
);
await assert.rejects(
  prepareCopilotProjectInput(root, 'Inspect', [], { inputModalities: [] }),
  /不支持 text/,
);
await assert.rejects(
  prepareCopilotProjectInput(
    root,
    'Inspect',
    Array.from({ length: 17 }, () => ({
      kind: 'reference',
      path: 'script.ts',
    })),
    model,
  ),
  /16/,
);
const outside = join(base, 'outside');
await mkdir(outside);
await writeFile(join(outside, 'image.png'), png);
await symlink(outside, join(root, 'linked'), 'junction');
await assert.rejects(
  prepareCopilotProjectInput(
    root,
    'Inspect',
    [{ kind: 'image', path: 'linked/image.png' }],
    model,
  ),
  /链接/,
);
console.log(
  JSON.stringify({
    gate: 'P38 project input snapshot',
    result: 'passed',
    base,
    boundaries: [
      'modality',
      'byte snapshot',
      'draft mutation isolation',
      'file reference',
      'size',
      'path',
      'junction',
    ],
  }),
);
