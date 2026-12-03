// Inspection only: no vendor code, signing, output package or desktop fallback.
import { openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';
import { preflightRestrictedPlatform } from '../../studio/workspace/restricted-platform-preflight.ts';
import { RESTRICTED_REQUEST_BYTES } from '../../studio/contracts/restricted-platform.ts';

if (process.argv.length !== 4) throw Error('Usage: node packaging/restricted/preflight.mjs <trusted-player> <request.json>');
const fd = openSync(resolve(process.argv[3]), 'r');
let request;
try {
  const stat = fstatSync(fd);
  if (!stat.isFile() || stat.size > RESTRICTED_REQUEST_BYTES) throw Error('RESTRICTED_PLATFORM_REQUEST_CAPACITY');
  const bytes = Buffer.alloc(RESTRICTED_REQUEST_BYTES + 1);
  let used = 0;
  while (used < bytes.length) {
    const n = readSync(fd, bytes, used, bytes.length - used, null);
    if (n === 0) break;
    used += n;
  }
  if (used > RESTRICTED_REQUEST_BYTES) throw Error('RESTRICTED_PLATFORM_REQUEST_CAPACITY');
  request = JSON.parse(bytes.subarray(0, used).toString('utf8'));
} finally { closeSync(fd); }
console.log(JSON.stringify(preflightRestrictedPlatform(resolve(process.argv[2]), request)));
process.exitCode = 2;
