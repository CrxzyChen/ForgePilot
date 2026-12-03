// Test-only controlled boundary in the MCP child. Never imported by product code.
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeSessionHost } from '../../studio/runtime-host/native-session-host.ts';

const directory = process.env.R16_PAUSE_TEST_DIRECTORY;
if (!directory) throw Error('R16_PAUSE_TEST_DIRECTORY_REQUIRED');
// Save solely for delegation with the original receiver.
// oxlint-disable-next-line typescript/unbound-method
const advance = NativeSessionHost.prototype.advanceSummary;
let calls = 0;
NativeSessionHost.prototype.advanceSummary = async function (...args) {
  if (++calls === 2) {
    writeFileSync(join(directory, 'entered.json'), JSON.stringify({ pid: process.pid, calls }));
    while (!existsSync(join(directory, 'release.json'))) await delay(5);
    if (process.env.R16_PAUSE_TEST_FAILURE === '1') throw Error('CONTROLLED_MCP_ADVANCE_FAILURE');
  }
  return Reflect.apply(advance, this, args);
};
