import assert from 'node:assert/strict';
import { directionalShadowSettings, deriveDirectionalShadow } from '../studio/resource-validation/model-shadow-settings.ts';
const source = {
  version: 1,
  center: [1, 2, 3],
  radius: 2,
  resolution: 512,
  bias: 0.002,
};
const saved = JSON.parse(JSON.stringify(source));
const parsed = directionalShadowSettings(saved)!;
assert.deepEqual(parsed, source);
parsed.center[0] = 9;
assert.equal(saved.center[0], 1, 'Validation must detach mutable data');
assert.equal(directionalShadowSettings(undefined), undefined);
for (const bad of [
  null,
  false,
  {},
  { ...source, version: 2 },
  { ...source, textureHandle: 5 },
  { ...source, center: [0, 0] },
  { ...source, center: [NaN, 0, 0] },
  { ...source, radius: Infinity },
  { ...source, radius: 0 },
  { ...source, resolution: 4096 },
  { ...source, bias: -0.001 },
  { ...source, bias: 0.051 },
])
  assert.throws(() => directionalShadowSettings(bad));
for (const resolution of [256, 512, 1024, 2048]) {
  const frame = deriveDirectionalShadow({ ...source, resolution }, [0, -1, 0])!;
  assert.equal(frame.resolution, resolution);
  assert.equal(frame.normalizedBias, source.bias / frame.depthSpan);
  assert(frame.matrix.every(Number.isFinite));
}
assert.throws(() => deriveDirectionalShadow(source, [0, 0, 0]));
assert.deepEqual(
  deriveDirectionalShadow(source, [0, -1, 0]),
  deriveDirectionalShadow(saved, [0, -1, 0]),
);
console.log(
  'Shadow settings: JSON round-trip, detached validation, bounded inputs and world-meter bias passed. Public integration remains pending.',
);
