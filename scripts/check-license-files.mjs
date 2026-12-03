import { temporaryFixture } from './test-support/run-storage.mjs';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { copyStudioLicenses, verifyStudioLicenses, verifyLicenseSources } from './studio-license-files.mjs';

const root = resolve(import.meta.dirname, '..');
verifyLicenseSources(root);
mkdirSync(join(root, 'artifacts'), { recursive: true });
const appRoot = temporaryFixture('license-package');
copyStudioLicenses(root, appRoot);
verifyStudioLicenses(root, appRoot);
assert.equal(
  JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages['']
    .license,
  'Apache-2.0',
);
assert.match(
  readFileSync(join(root, 'Cargo.toml'), 'utf8'),
  /license = "Apache-2.0"/,
);
const notice = join(appRoot, 'vendor/codex/NOTICE');
unlinkSync(notice);
assert.throws(() => verifyStudioLicenses(root, appRoot));
copyStudioLicenses(root, appRoot);
writeFileSync(notice, 'truncated attribution');
assert.throws(() => verifyStudioLicenses(root, appRoot));
copyStudioLicenses(root, appRoot);
const chromiumNotice = join(appRoot, 'third-party/accesskit-licenses/LICENSE.chromium');
unlinkSync(chromiumNotice);
assert.throws(() => verifyStudioLicenses(root, appRoot));
writeFileSync(chromiumNotice, 'truncated Chromium notice');
assert.throws(() => verifyStudioLicenses(root, appRoot));
copyStudioLicenses(root, appRoot);
const packager = readFileSync(
  join(root, 'scripts/package-studio-windows.mjs'),
  'utf8',
);
assert.match(packager, /copyStudioLicenses\(root, appRoot\)/);
console.log(
  'Source and Studio package licenses passed (missing and modified Codex and Chromium notices rejected).',
);
