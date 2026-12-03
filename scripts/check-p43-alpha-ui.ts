import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import electron from 'electron';
const root = resolve('.'),
  project = realpathSync(process.argv[2] ?? ''),
  inside = relative(resolve('artifacts'), project);
assert(
  inside && !inside.startsWith('..') && !inside.includes(':'),
  'Only isolated artifact fixtures are allowed.',
);
const profile = mkdtempSync(join(tmpdir(), 'forgepilot-alpha-ui-'));
const scene =
    process.argv.includes('--toon-scene') ||
    process.argv.includes('--mask-scene'),
  toon =
    process.argv.includes('--import-emission') ||
    process.argv.includes('--emission-texture') ||
    process.argv.includes('--toon') ||
    process.argv.includes('--slot') ||
    scene;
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
      AIGAME_TEST_NODE: process.execPath,
      AIGAME_STUDIO_P44_MATERIAL_PREVIEW: process.argv.includes(
        '--material-preview',
      )
        ? '1'
        : '',
      AIGAME_STUDIO_P44_PREVIEW_SHADOW_ONLY: process.argv.includes(
        '--preview-shadow',
      )
        ? '1'
        : '',
      AIGAME_STUDIO_P44_IMPORT_EMISSION_ONLY: process.argv.includes(
        '--import-emission',
      )
        ? '1'
        : '',
      AIGAME_STUDIO_P44_EMISSION_TEXTURE_ONLY: process.argv.includes(
        '--emission-texture',
      )
        ? '1'
        : '',
      AIGAME_STUDIO_ROOT: root,
      AIGAME_STUDIO_P44_PREVIEW_REOPEN: process.argv.includes(
        '--preview-reopen',
      )
        ? '1'
        : '',
      AIGAME_STUDIO_P44_PREVIEW_SETTINGS_ONLY: process.argv.includes(
        '--preview-config',
      )
        ? '1'
        : '',
      AIGAME_STUDIO_USER_DATA: profile,
      AIGAME_STUDIO_P36_GATE_PROJECT: project,
      AIGAME_STUDIO_P42_CONTROL_ONLY: '1',
      AIGAME_STUDIO_P43_ALPHA_ONLY: toon ? '' : '1',
      AIGAME_STUDIO_P44_TOON_ONLY: toon ? '1' : '',
      AIGAME_STUDIO_P44_SLOT_ONLY: process.argv.includes('--slot') ? '1' : '',
      AIGAME_STUDIO_P44_SCENE_ONLY: scene ? '1' : '',
      AIGAME_STUDIO_P44_MASK_SCENE: process.argv.includes('--mask-scene')
        ? '1'
        : '',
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
