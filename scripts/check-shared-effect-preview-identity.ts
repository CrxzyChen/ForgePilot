/// <reference types="node" />
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { sharedEffectFixture } from './shared-effect-fixture.ts';
import type { SharedAssetRelease } from '../studio/contracts/shared-assets.ts';
import { hash, json } from '../studio/asset-library/files.ts';
import { matchesSharedEffectPreview } from '../studio/electron/renderer/features/shared-assets/shared-effect-preview.ts';

const output = resolve(
  process.argv[2] ?? 'artifacts/shared-effect-preview-identity-' + Date.now(),
);
assert(!existsSync(output));
mkdirSync(output, { recursive: true });
const fixture = sharedEffectFixture();
const release: SharedAssetRelease = {
  version: 'shared-asset-release/6',
  libraryId: 'library:neutral',
  assetId: 'asset:effect',
  revision: 1,
  previousHash: null,
  createdAt: '2026-11-06T00:00:00Z',
  name: 'Neutral effect',
  tags: [],
  note: '',
  content: fixture.content,
};
const releaseHash = hash(json(release));
function crc(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++)
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function png(width = 960, height = 540) {
  const chunk = (name: string, data: Buffer) => {
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length);
    result.write(name, 4);
    data.copy(result, 8);
    result.writeUInt32BE(crc(result.subarray(4, -4)), result.length - 4);
    return result;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return (
    'data:image/png;base64,' +
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(Buffer.alloc((1 + width * 4) * height))),
      chunk('IEND', Buffer.alloc(0)),
    ]).toString('base64')
  );
}
const image = png();
const preview = () => ({
  kind: 'effect',
  name: release.name,
  identity: {
    libraryId: release.libraryId,
    assetId: release.assetId,
    revision: release.revision,
    releaseHash,
    resourceId: release.content.resourceId,
    sourceHash: release.content.effect!.sourceHash,
    bindingHash: 'c'.repeat(64),
    recipeHash: 'd'.repeat(64),
  },
  ticksPerSecond: 60,
  durationTicks: 60,
  audio: { playback: 'NOT_PLAYED', cueCount: 1 },
  samples: [0, 6, 30, 60].map((tick, index) => ({
    index,
    tick,
    width: 960,
    height: 540,
    snapshotHash: hash('snapshot:' + tick),
    observationHash: hash('observation:' + tick),
    burstEmissionCount: index ? 1 : 0,
    dataUrl: image,
  })),
});
const accepts = (value: unknown, selected = release, expected = releaseHash) =>
  matchesSharedEffectPreview(value, selected, expected);
function reject(edit: (value: ReturnType<typeof preview>) => void) {
  const value = preview();
  edit(value);
  assert.equal(accepts(value), false);
}
const cases: { name: string; status: 'PASS' }[] = [];
function check(name: string, run: () => void) {
  run();
  cases.push({ name, status: 'PASS' });
}
try {
  check(
    'one_to_four_actual_png_phase_envelopes_are_valid_and_owned_inputs_unchanged',
    () => {
      const value = preview(),
        before = JSON.stringify(value);
      for (let n = 1; n <= 4; n++)
        assert.equal(
          accepts({ ...value, samples: value.samples.slice(0, n) }),
          true,
        );
      assert.equal(JSON.stringify(value), before);
      const end = preview();
      end.samples = [{ ...end.samples[0], tick: 60 }];
      assert(accepts(end));
    },
  );
  check(
    'foreign_asset_release_source_and_invalid_unverifiable_hashes_reject',
    () => {
      for (const key of [
        'libraryId',
        'assetId',
        'releaseHash',
        'resourceId',
        'sourceHash',
      ] as const)
        reject((v) => {
          v.identity[key] += 'other';
        });
      reject((v) => {
        v.identity.revision = 2;
      });
      reject((v) => {
        v.name = 'Another asset';
      });
      for (const key of ['bindingHash', 'recipeHash'] as const)
        reject((v) => {
          v.identity[key] = 'A'.repeat(64);
        });
      assert(
        !accepts(preview(), { ...release, version: 'shared-asset-release/5' }),
      );
      assert(!accepts(preview(), release, 'x'.repeat(64)));
      assert(!accepts({ kind: 'texture' }));
      assert(
        !accepts(preview(), {
          ...release,
          content: { ...release.content, kind: 'texture' },
        }),
      );
      assert(
        accepts(
          { kind: 'texture' },
          { ...release, content: { ...release.content, kind: 'texture' } },
        ),
      );
    },
  );
  check('sample_order_index_duration_and_clock_remain_bounded', () => {
    reject((v) => {
      v.samples = [];
    });
    reject((v) => {
      v.samples.push({ ...v.samples[3], index: 4 });
    });
    reject((v) => {
      v.samples[1].tick = 0;
    });
    reject((v) => {
      v.samples.reverse();
    });
    for (const tick of [-1, 61, 0.5, NaN])
      reject((v) => {
        v.samples[0].tick = tick;
      });
    reject((v) => {
      v.samples[0].index = 1;
    });
    for (const duration of [0, 4201, 60.5, Infinity])
      reject((v) => {
        v.durationTicks = duration;
      });
    reject((v) => {
      v.ticksPerSecond = 30;
    });
    const long = preview();
    long.durationTicks = 4200;
    long.samples[3].tick = 4200;
    assert(accepts(long));
  });
  check(
    'image_dimensions_base64_headers_trailers_and_existing_byte_limit_reject_bad_dto',
    () => {
      reject((v) => {
        v.samples[0].width = 1920;
      });
      reject((v) => {
        v.samples[0].height = 1080;
      });
      reject((v) => {
        v.samples[0].dataUrl = png(961, 540);
      });
      for (const data of [
        'https://untrusted/image.png',
        'data:image/jpeg;base64,AAAA',
        image.slice(0, -16),
        image.replace('base64,', 'base64,!'),
        'data:image/png;base64,' +
          'A'.repeat(4 * Math.ceil((4 * 1024 * 1024) / 3) + 4),
      ])
        reject((v) => {
          v.samples[0].dataUrl = data;
        });
      reject((v) => {
        v.samples[0].snapshotHash = 'wrong';
      });
      reject((v) => {
        v.samples[0].observationHash = '';
      });
    },
  );
  check(
    'audio_is_never_claimed_played_and_emission_counts_remain_plausible',
    () => {
      reject((v) => {
        v.audio.playback = 'PLAYED';
      });
      for (const n of [-1, 0, 1.5, 17])
        reject((v) => {
          v.audio.cueCount = n;
        });
      for (const n of [-1, 0.5, 257, NaN])
        reject((v) => {
          v.samples[0].burstEmissionCount = n;
        });
      const value = preview();
      value.samples[0].burstEmissionCount = 256;
      assert(accepts(value));
      const silent = {
        ...release,
        content: {
          ...release.content,
          assets: release.content.assets.filter((a) => a.kind !== 'audio'),
        },
      };
      assert(!accepts(value, silent));
      value.audio.cueCount = 0;
      assert(accepts(value, silent));
      for (const invalid of [
        null,
        [],
        {},
        { kind: 'effect' },
        { ...preview(), identity: null },
        { ...preview(), audio: null },
        { ...preview(), samples: [null] },
      ])
        assert.equal(accepts(invalid), false);
    },
  );
  check(
    'actual_manager_has_effect_guards_in_selection_and_draft_install_paths',
    () => {
      const file = resolve(
        'studio/electron/renderer/features/shared-assets/AssetLibraryManager.tsx',
      );
      const tree = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const calls: string[] = [];
      function walk(node: ts.Node) {
        if (
          ts.isCallExpression(node) &&
          node.expression.getText(tree) === 'matchesSharedEffectPreview'
        )
          calls.push(node.arguments.map((a) => a.getText(tree)).join('|'));
        ts.forEachChild(node, walk);
      }
      walk(tree);
      assert.deepEqual(calls, [
        'selectedPreview|selectedRelease|ref.releaseHash',
        'rendered|value.release|value.draftHash',
      ]);
    },
  );
  writeFileSync(
    join(output, 'result.json'),
    json({
      status: 'PASS',
      passed: cases.length,
      failed: 0,
      cases,
      scope:
        'Pure UI DTO validation and actual manager guard callsites; PNG envelope only, not full PNG/browser decode; no backend source parsing/native/GPU/Electron.',
    }),
  );
  console.log(JSON.stringify(cases));
} catch (error) {
  writeFileSync(
    join(output, 'failure.json'),
    json({
      cases,
      error: String(error),
      stack: error instanceof Error ? error.stack : null,
    }),
  );
  throw error;
}
