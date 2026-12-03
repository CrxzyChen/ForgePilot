import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, realpathSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
const root = resolve('.'),
  source = realpathSync(process.argv[2] ?? ''),
  inside = relative(resolve('artifacts'), source),
  mode = process.argv.includes('--import') ? 'import' : 'shared';
assert(
  inside && !inside.startsWith('..') && !inside.includes(':'),
  'Only isolated artifact fixtures are allowed',
);
const evidence = mkdtempSync(join(root, 'artifacts/p43-occlusion-ui-')),
  project = join(evidence, 'project');
cpSync(source, project, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'forgepilot-ao-ui-'));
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
      AIGAME_STUDIO_P44_TOON_ONLY: '1',
      AIGAME_STUDIO_P43_AO_UI: mode,
      AIGAME_STUDIO_P43_BLEND_UI: process.argv.includes('--blend') ? '1' : '',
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
