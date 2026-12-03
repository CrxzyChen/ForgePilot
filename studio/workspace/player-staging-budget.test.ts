import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitsPlayerStaging } from './player-build-service.ts';

void test('a larger preview catalog keeps supplemental data and default diagnostics bounded', () => {
  const MiB = 1024 * 1024;
  assert(fitsPlayerStaging(512 * MiB, 1 * MiB));
  assert(!fitsPlayerStaging(512 * MiB + 1, 0));
  assert(fitsPlayerStaging(668_000_000, 2 * MiB, 1024 * MiB));
  assert(!fitsPlayerStaging(1024 * MiB + 1, 0, 1024 * MiB));
  assert(!fitsPlayerStaging(700 * MiB, 512 * MiB + 1, 1024 * MiB));
});
