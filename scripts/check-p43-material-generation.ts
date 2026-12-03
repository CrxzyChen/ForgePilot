import assert from 'node:assert/strict';
import { MATERIAL_GENERATION_CHANNELS, materialGenerationRequest, type MaterialGenerationChannel } from '../studio/electron/renderer/material-generation-request.ts';
for (const path of [
  'assets/materials/铜质外壳.material.json',
  'assets/materials/ABC.material.json',
  'assets/materials/' + 'x'.repeat(200) + '.material.json',
]) {
  for (const channel of Object.keys(
    MATERIAL_GENERATION_CHANNELS,
  ) as MaterialGenerationChannel[]) {
    const value = materialGenerationRequest(path, 'Test material', channel);
    assert.match(value.outputName, /^[a-z0-9][a-z0-9._-]{0,95}$/);
    assert(value.prompt.includes(path));
    assert(value.prompt.includes('ChangeSet'));
    assert.equal(value.kind, 'image');
    assert(!('providerId' in value));
  }
}
assert(
  materialGenerationRequest('a', 'b', 'normalTexture').prompt.includes('+Y'),
);
assert(
  materialGenerationRequest(
    'a',
    'b',
    'metallicRoughnessTexture',
  ).prompt.includes('G=粗糙度、B=金属度'),
);
assert.throws(() =>
  materialGenerationRequest('a', 'b', 'invalid' as MaterialGenerationChannel),
);
console.log(
  'Material generation request passed: five channels, safe names, explicit data-map constraints, no embedded provider.',
);
