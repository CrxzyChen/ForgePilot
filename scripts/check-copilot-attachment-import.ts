import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, mkdirSync, symlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { importCopilotAttachment } from '../studio/electron/copilot-attachment-import.ts';
import { prepareCopilotProjectInput } from '../studio/electron/copilot-project-input.ts';
const root = mkdtempSync(resolve('artifacts/copilot-attachment-'));
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=';
const a = await importCopilotAttachment(root, {
  name: 'image.png',
  base64: png,
});
const b = await importCopilotAttachment(root, {
  name: 'image.png',
  base64: png,
});
assert.notEqual(a.path, b.path);
assert.equal(readFileSync(join(root, a.path)).toString('base64'), png);
const prepared = await prepareCopilotProjectInput(root, 'inspect', [a], {
  inputModalities: ['text', 'image'],
});
assert(prepared.input.some((i) => i.type === 'image' && i.url.endsWith(png)));
const ref = await importCopilotAttachment(root, {
  name: '../notes.txt',
  base64: Buffer.from('notes').toString('base64'),
});
assert.equal(ref.kind, 'reference');
assert(!ref.path.includes('../'));
await assert.rejects(
  importCopilotAttachment(root, {
    name: 'fake.png',
    base64: Buffer.from('not image').toString('base64'),
  }),
);
await assert.rejects(
  importCopilotAttachment(root, {
    name: 'big.png',
    base64: 'a'.repeat(23 * 1024 * 1024),
  }),
);
await assert.rejects(
  importCopilotAttachment(root, { name: 'bad', base64: 'abcd=' }),
);
const linked = join(root, 'linked'),
  outside = join(root, 'outside');
mkdirSync(linked);
mkdirSync(outside);
symlinkSync(outside, join(linked, '.aigame'), 'junction');
await assert.rejects(
  importCopilotAttachment(linked, { name: 'image.png', base64: png }),
);
console.log(
  JSON.stringify({
    result: 'passed',
    root,
    checks: [
      'snapshot roundtrip',
      'unique names',
      'reference path sanitization',
      'invalid image',
      'size limit',
      'base64',
      'junction rejection',
    ],
  }),
);
