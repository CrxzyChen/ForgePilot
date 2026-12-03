import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const upstreamHashes = {
  'third-party/codex/LICENSE': 'd17f227e4df5da1600391338865ce0f3055211760a36688f816941d58232d8dc',
  'third-party/codex/NOTICE': '9d71575ecfd9a843fc1677b0efb08053c6ba9fd686a0de1a6f5382fd3c220915',
  'third-party/accesskit-licenses/AUTHORS': '3bab8c36f6a85657504aaefb37c7ff34e29b8c917290f3d28a1f0920c992e502',
  'third-party/accesskit-licenses/LICENSE-APACHE': '62c7a1e35f56406896d7aa7ca52d0cc0d272ac022b5d2796e7d6905db8a3636a',
  'third-party/accesskit-licenses/LICENSE-MIT': '23f18e03dc49df91622fe2a76176497404e46ced8a715d9d2b67a7446571cca3',
  'third-party/accesskit-licenses/LICENSE.chromium': '845022e0c1db1abb41a6ba4cd3c4b674ec290f3359d9d3c78ae558d4c0ed9308',
};
const files = [
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
  ...Object.keys(upstreamHashes),
  'third-party/codex/RATATUI-MIT-LICENSE',
  'third-party/cpal/LICENSE',
  'third-party/wgpu-hal/LICENSE.APACHE',
  'third-party/wgpu-hal/LICENSE.MIT',
  'third-party/rapier2d/LICENSE',
  'third-party/rapier3d/LICENSE',
  'third-party/parry3d/LICENSE',
  'third-party/recastnavigation-rs/LICENSE.txt',
  'third-party/recastnavigation-rs/recastnavigation/License.txt',
  'third-party/noto-sans-sc/OFL.txt',
  'third-party/ai-game-sans-sc/original-OFL.txt',
  'third-party/ai-game-sans-sc/donor-OFL.txt',
  'third-party/ai-game-sans-sc/manifest.json',
  'third-party/ai-game-sans-sc/README.md',
];

function text(path) {
  return readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
}

export function verifyLicenseSources(root) {
  const pkg = JSON.parse(text(join(root, 'package.json')));
  assert.equal(pkg.license, 'Apache-2.0');
  assert.equal(
    pkg.dependencies['@openai/codex'],
    '0.170.0',
    'Codex upgrade requires reviewing and refreshing third-party licenses',
  );
  for (const [file, hash] of Object.entries(upstreamHashes)) {
    assert.equal(
      createHash('sha256')
        .update(text(join(root, file)))
        .digest('hex'),
      hash,
      'Upstream license/notice must remain intact: ' + file,
    );
  }
  assert.match(text(join(root, 'LICENSE')), /Version 2.0, January 2004/);
  for (const file of files) assert.ok(text(join(root, file)).trim().length > 0);
}

export function copyStudioLicenses(root, appRoot) {
  verifyLicenseSources(root);
  for (const file of files) {
    const destination = join(appRoot, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(root, file), destination);
  }
  for (const file of ['LICENSE', 'NOTICE', 'RATATUI-MIT-LICENSE']) {
    const destination = join(appRoot, 'vendor/codex', file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(join(root, 'third-party/codex', file), destination);
  }
  verifyStudioLicenses(root, appRoot);
}

export function verifyStudioLicenses(root, appRoot) {
  for (const file of files)
    assert.equal(text(join(appRoot, file)), text(join(root, file)));
  for (const file of ['LICENSE', 'NOTICE', 'RATATUI-MIT-LICENSE']) {
    assert.equal(
      text(join(appRoot, 'vendor/codex', file)),
      text(join(root, 'third-party/codex', file)),
    );
  }
}
