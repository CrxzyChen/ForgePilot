import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { app, nativeImage } from 'electron';

// Capability inspection only: no window, game, profile collection, or forced GC.
const output = process.argv[2];
assert(output);
const digest = value => createHash('sha256').update(value).digest('hex');
void app.whenReady().then(() => {
  const input = Buffer.alloc(400 * 48 * 4, 255);
  const image = nativeImage.createFromBitmap(input, { width: 400, height: 48, scaleFactor: 1 });
  const before = { size: image.getSize(), scales: image.getScaleFactors(), bitmapSha256: digest(image.toBitmap()) };
  image.addRepresentation({ width: 1, height: 1, scaleFactor: 1, buffer: Buffer.alloc(4, 0) });
  const after = { size: image.getSize(), scales: image.getScaleFactors(), bitmapSha256: digest(image.toBitmap()) };
  const retirementMembers = Object.fromEntries(['destroy', 'dispose', 'removeRepresentation']
    .map(name => [name, typeof image[name]]));
  assert.deepEqual(before.size, { width: 400, height: 48 });
  assert.deepEqual(after.size, before.size);
  assert.equal(after.bitmapSha256, before.bitmapSha256);
  assert.equal(after.scales.length, before.scales.length + 1);
  assert(Object.values(retirementMembers).every(type => type === 'undefined'));
  writeFileSync(output, JSON.stringify({
    identity: 'r16-nativeimage-retirement-capability/1', status: 'OBSERVED',
    versions: process.versions, before, after, retirementMembers,
    conclusion: 'addRepresentation appends and leaves original pixels accessible; it cannot be used to retire the captured bitmap. Direct member reads find no destroy/dispose/removeRepresentation method on this installed NativeImage.',
    limits: 'Capability result only. Not an allocation profile, leak diagnosis or memory qualification. No product/observer change adopted.',
  }, null, 2));
  app.exit(0);
}).catch(error => {
  writeFileSync(output, JSON.stringify({ status: 'FAIL', error: String(error.stack ?? error) }, null, 2));
  app.exit(1);
});
