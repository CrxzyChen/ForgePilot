import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import schema from '../../schemas/effect-source.json' with { type: 'json' };
import {
  NATIVE_BURST3D_DESCRIPTOR,
  type Burst3D,
} from '../contracts/native-burst3d.ts';
import type { EffectSource } from '../contracts/effect-source.ts';
import { decodeNativeAudioWave } from '../compiler/native-audio-wave.ts';
import {
  parseEffectSource,
  effectResourceDependencies,
  validateEffectAudioDurations,
} from './effect-source.ts';

const shape = new Ajv2020({ allErrors: true, strict: true }).compile(schema);
const zero = () => ({ x: 0, y: 0, z: 0 });
function source(): EffectSource {
  const burst = Object.fromEntries(
    NATIVE_BURST3D_DESCRIPTOR.fields.map((field) => [
      field.name,
      structuredClone(field.default),
    ]),
  ) as Burst3D;
  Object.assign(burst, {
    detachOnTrigger: true,
    surface: 'alpha',
    facing: 'billboard',
    durationTicks: 60,
    maxBursts: 1,
    alphaCurve: { x: 0, y: 1, z: 0 },
  });
  return {
    version: 'effect-source/1',
    effectId: 'effect:neutral',
    name: 'Neutral effect',
    ticksPerSecond: 60,
    durationTicks: 90,
    layers: [
      {
        id: 'layer:fire',
        delayTicks: 0,
        meshResourceId: 'mesh:fire',
        offset: zero(),
        rotation: zero(),
        scale: { x: 1, y: 1, z: 1 },
        orientToNormal: true,
        burst,
      },
    ],
    audio: [
      {
        id: 'audio:impact',
        delayTicks: 0,
        clipResourceId: 'audio:clip',
        volume: 0.7,
        referenceDistance: 2,
        maximumDistance: 100,
      },
    ],
    lights: [
      {
        id: 'light:flash',
        delayTicks: 0,
        durationTicks: 12,
        offset: zero(),
        light: { color: '#ffbd78', intensity: 12, radius: 5 },
        intensityCurve: { x: 1, y: 0.4, z: 0 },
      },
    ],
    preview: { sampleTicks: [0, 6, 30, 90] },
  };
}
const parse = (value: unknown) => parseEffectSource(JSON.stringify(value));
function rejects(
  edit: (value: EffectSource) => void,
  code = 'EFFECT_SOURCE_INVALID',
) {
  const value = source();
  edit(value);
  assert.throws(
    () => parse(value),
    (error: unknown) =>
      !!error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === code,
    `Expected ${code}`,
  );
}
const cases: { name: string; outcome: string; error?: string }[] = [];
function check(name: string, run: () => void) {
  try {
    run();
    cases.push({ name, outcome: 'PASS' });
  } catch (error) {
    cases.push({
      name,
      outcome: 'FAIL',
      error: error instanceof Error ? error.stack : String(error),
    });
  }
}

check(
  'full_source_preserves_original_capabilities_and_independent_values',
  () => {
    const value = source();
    const smoke = structuredClone(value.layers[0]);
    Object.assign(smoke, {
      id: 'layer:smoke',
      delayTicks: 6,
      medium: {
        version: 'native-particle-medium/1',
        softDistance: 1.3,
        density: 1.05,
        lighting: 'smoke',
        scattering: 0.1,
      },
    });
    Object.assign(smoke.burst, {
      version: 'native-burst3d/6',
      durationTicks: 1440,
      maxBursts: 32,
    });
    value.layers.push(smoke);
    value.durationTicks = 2700;
    value.preview.sampleTicks = [0, 6, 1446, 2700];
    const bytes = JSON.stringify(value),
      admitted = parseEffectSource(bytes);
    assert.equal(shape(value), true, JSON.stringify(shape.errors));
    assert.deepEqual(admitted, value);
    assert.equal(JSON.stringify(value), bytes);
    admitted.layers[0].burst.velocity.x = 17;
    assert.equal(value.layers[0].burst.velocity.x, 0);
    assert.equal(admitted.layers[1].burst.durationTicks, 1440);
    assert.equal(admitted.durationTicks, 2700);
  },
);

check('strict_source_shape_versions_identity_and_bounded_capacity', () => {
  rejects((v) => {
    (v as unknown as Record<string, unknown>).runtime = {};
  });
  rejects((v) => {
    (v as unknown as Record<string, unknown>).version = 'effect-source/2';
  });
  rejects((v) => {
    (v as unknown as Record<string, unknown>).ticksPerSecond = 30;
  });
  rejects((v) => {
    v.effectId = 'unnamespaced';
  });
  rejects((v) => {
    v.audio[0].id = v.layers[0].id;
  });
  rejects((v) => {
    v.layers[0].scale.x = 2 ** -127;
  });
  rejects((v) => {
    v.layers[0].rotation.x = 360001;
  });
  rejects((v) => {
    v.layers = [];
  }, 'EFFECT_SOURCE_LIMIT');
  for (const [key, count] of [
    ['layers', 17],
    ['audio', 17],
    ['lights', 5],
  ] as const) {
    rejects((v) => {
      const row = v[key][0];
      (v as unknown as Record<string, unknown>)[key] = Array.from(
        { length: count },
        (_, i) => ({ ...row, id: `cue:item-${i}` }),
      );
    }, 'EFFECT_SOURCE_LIMIT');
  }
  const text = JSON.stringify(source());
  assert.throws(() => parseEffectSource(text + ' '.repeat(256 * 1024)), {
    code: 'EFFECT_SOURCE_LIMIT',
  });
  assert.throws(() => parseEffectSource(' '.repeat(256 * 1024 - 1) + '界'), {
    code: 'EFFECT_SOURCE_LIMIT',
  });
  const unknown = source();
  (unknown.layers[0] as unknown as Record<string, unknown>).texture =
    'image:direct';
  assert.equal(shape(unknown), false);
  assert.throws(() => parse(unknown), { code: 'EFFECT_SOURCE_INVALID' });
});

check(
  'burst_template_and_original_version_particle_rules_remain_enforced',
  () => {
    for (const [key, value] of [
      ['startTick', 0],
      ['seed', 1],
      ['delayTicks', 1],
      ['detachOnTrigger', false],
    ] as const)
      rejects((v) => {
        Object.assign(v.layers[0].burst, { [key]: value });
      });
    rejects((v) => {
      v.layers[0].burst.origin.x = 1;
    });
    rejects((v) => {
      v.layers[0].burst.worldSpace = true;
    }, 'NATIVE_BURST3D_INVALID');
    rejects((v) => {
      v.layers[0].burst.atlasFrames = 2;
    }, 'NATIVE_BURST3D_INVALID');
    rejects((v) => {
      v.layers[0].burst.facing = 'directional';
      v.layers[0].burst.rotation = 0.1;
    }, 'NATIVE_BURST3D_INVALID');
    rejects((v) => {
      v.layers[0].burst.durationTicks = 121;
    }, 'NATIVE_BURST3D_INVALID');
    rejects((v) => {
      v.layers[0].burst.maxBursts = 17;
    }, 'NATIVE_BURST3D_INVALID');
    rejects((v) => {
      v.layers[0].burst.version = 'native-burst3d/6';
      v.layers[0].burst.alphaCurve.x = 1;
    }, 'NATIVE_BURST3D_INVALID');
    const v = source();
    Object.assign(v.layers[0].burst, {
      version: 'native-burst3d/6',
      maxBursts: 64,
    });
    v.layers = Array.from({ length: 4 }, (_, i) => ({
      ...structuredClone(v.layers[0]),
      id: `layer:copy-${i}`,
    }));
    assert.equal(
      parse(v).layers.reduce(
        (n, l) => n + l.burst.count * l.burst.maxBursts,
        0,
      ),
      256,
    );
    v.layers.push({ ...structuredClone(v.layers[0]), id: 'layer:overflow' });
    assert.throws(() => parse(v), { code: 'EFFECT_SOURCE_LIMIT' });
  },
);

check('medium_light_and_audio_reuse_original_failure_boundaries', () => {
  for (const medium of [
    null,
    [],
    1,
    {
      version: 'native-particle-medium/1',
      softDistance: 1,
      density: 1,
      lighting: 'smoke',
      scattering: 0,
    },
  ]) {
    rejects((v) => {
      Object.assign(v.layers[0], { medium });
      v.layers[0].burst.surface = 'additive';
    }, 'NATIVE_PARTICLE_MEDIUM_INVALID');
  }
  rejects((v) => {
    v.lights[0].light.radius = 0;
  }, 'NATIVE_RENDER_POLICY_INVALID');
  rejects((v) => {
    v.lights[0].light.radius = 2 ** -127;
  }, 'NATIVE_RENDER_POLICY_INVALID');
  rejects((v) => {
    v.lights[0].light.intensity = 17;
  }, 'NATIVE_RENDER_POLICY_INVALID');
  rejects((v) => {
    v.lights[0].light.color = '#ffffff80';
  }, 'NATIVE_RENDER_POLICY_INVALID');
  rejects((v) => {
    v.lights[0].intensityCurve.z = 0.01;
  });
  rejects((v) => {
    v.audio[0].maximumDistance = v.audio[0].referenceDistance;
  }, 'NATIVE_AUDIO2_COMPONENT_INVALID');
  const edge = source();
  edge.lights[0].light = {
    color: '#ffffffFF',
    intensity: 16,
    radius: 2 ** -126,
  };
  assert.equal(shape(edge), true, JSON.stringify(shape.errors));
  assert.deepEqual(parse(edge).lights, edge.lights);
});

check(
  'cue_delay_duration_and_preview_keep_long_effects_and_explicit_tail',
  () => {
    const v = source();
    v.layers[0].delayTicks = 30;
    assert.equal(parse(v).durationTicks, 90);
    v.layers[0].delayTicks = 31;
    assert.throws(() => parse(v), { code: 'EFFECT_SOURCE_INVALID' });
    rejects((v) => {
      v.layers[0].delayTicks = 601;
    });
    rejects((v) => {
      v.lights[0].delayTicks = 80;
    });
    rejects((v) => {
      v.audio[0].delayTicks = 90;
    });
    for (const ticks of [[1, 1], [10, 9], [0, 91], [0.5]])
      rejects((v) => {
        v.preview.sampleTicks = ticks;
      });
    const long = source();
    long.durationTicks = 4200;
    long.layers[0].delayTicks = 600;
    Object.assign(long.layers[0].burst, {
      version: 'native-burst3d/6',
      durationTicks: 3600,
    });
    long.preview.sampleTicks = [0, 600, 3600, 4200];
    assert.equal(parse(long).layers[0].burst.durationTicks, 3600);
  },
);

check(
  'typed_dependencies_dedupe_without_material_texture_or_cross_kind_aliases',
  () => {
    const v = source();
    v.layers.push({ ...structuredClone(v.layers[0]), id: 'layer:second' });
    v.audio.push({ ...v.audio[0], id: 'audio:second' });
    assert.deepEqual(effectResourceDependencies(parse(v)), [
      { id: 'mesh:fire', kind: 'mesh' },
      { id: 'audio:clip', kind: 'audio' },
    ]);
    v.audio[0].clipResourceId = 'mesh:fire';
    assert.throws(() => parse(v), {
      code: 'EFFECT_SOURCE_DEPENDENCY_CONFLICT',
    });
  },
);

check('complete_decoded_wav_duration_uses_exact_frames_and_never_trims', () => {
  const frames = 8000,
    wave = Buffer.alloc(44 + frames * 2);
  wave.write('RIFF');
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVE', 8);
  wave.write('fmt ', 12);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(8000, 24);
  wave.writeUInt32LE(16000, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(frames * 2, 40);
  const decoded = decodeNativeAudioWave(wave),
    v = source();
  v.audio[0].delayTicks = 30;
  assert.equal(decoded.frames, 8000);
  const clips = new Map([
    ['audio:clip', { sampleRate: decoded.sampleRate, frames: decoded.frames }],
  ]);
  validateEffectAudioDurations(parse(v), clips);
  clips.set('audio:clip', { sampleRate: 8000, frames: 8001 });
  assert.throws(() => validateEffectAudioDurations(v, clips), {
    code: 'EFFECT_SOURCE_AUDIO_INVALID',
  });
  assert.throws(() => validateEffectAudioDurations(v, new Map()), {
    code: 'EFFECT_SOURCE_AUDIO_INVALID',
  });
  for (const meta of [
    { sampleRate: 7999, frames: 1 },
    { sampleRate: 8000, frames: 0 },
    { sampleRate: 8000, frames: 1.5 },
  ])
    assert.throws(
      () => validateEffectAudioDurations(v, new Map([['audio:clip', meta]])),
      { code: 'EFFECT_SOURCE_AUDIO_INVALID' },
    );
});

const result = {
  version: 'effect-source-checks/1',
  scope:
    'TS source and decoded WAV metadata admission; no native execution, GPU, library install or audible verification',
  cases,
  passed: cases.filter((c) => c.outcome === 'PASS').length,
  failed: cases.filter((c) => c.outcome === 'FAIL').length,
};
if (process.argv[2]) {
  mkdirSync(process.argv[2], { recursive: true });
  writeFileSync(
    path.join(process.argv[2], 'result.json'),
    JSON.stringify(result, null, 2),
  );
}
console.log(JSON.stringify(result, null, 2));
if (result.failed) process.exitCode = 1;
