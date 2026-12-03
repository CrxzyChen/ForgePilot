import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
const root = resolve('.'),
  project = realpathSync(process.argv[2] ?? ''),
  inside = relative(resolve('artifacts'), project);
assert(
  inside && !inside.startsWith('..') && !isAbsolute(inside),
  'Isolated artifact project required.',
);
const profile = mkdtempSync(join(tmpdir(), 'forgepilot-relax-ui-'));
const result = spawnSync(
  electron as unknown as string,
  [join(root, 'dist/electron/main/main.js')],
  {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
    env: {
      ...process.env,
      AIGAME_STUDIO_ROOT: root,
      AIGAME_STUDIO_USER_DATA: profile,
      AIGAME_STUDIO_P36_GATE_PROJECT: project,
      AIGAME_STUDIO_P42_CONTROL_ONLY: '1',
      AIGAME_STUDIO_P42_RELAX_ONLY: '1',
    },
  },
);
assert.equal(
  result.status,
  0,
  result.stdout + result.stderr + String(result.error ?? ''),
);
assert.match(result.stdout, /\[p42-client\].*"result":"passed"/u);
console.log(result.stdout);
