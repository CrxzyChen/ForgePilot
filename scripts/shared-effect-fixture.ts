import type { EffectSource } from '../studio/contracts/effect-source.ts';
import type { Burst3D } from '../studio/contracts/native-burst3d.ts';
import { NATIVE_BURST3D_DESCRIPTOR } from '../studio/contracts/native-burst3d.ts';
import type {
  SharedAssetContent,
  SharedAssetRecord,
} from '../studio/contracts/shared-assets.ts';
import { sharedAnimationFixture } from './shared-animation-fixture.ts';
import { hash, json } from '../studio/asset-library/files.ts';

/** Pure authored recipe/GLB + PCM fixture, not native readiness or an adopted game asset. */
export function sharedEffectFixture() {
  const base = sharedAnimationFixture();
  const sourcePath = 'effects/neutral.effect.json',
    modelPath = base.modelPath;
  const burst = Object.fromEntries(
    NATIVE_BURST3D_DESCRIPTOR.fields.map((field) => [
      field.name,
      structuredClone(field.default),
    ]),
  ) as Burst3D;
  Object.assign(burst, {
    version: 'native-burst3d/6',
    startTick: -1,
    seed: 0,
    delayTicks: 0,
    worldSpace: false,
    origin: { x: 0, y: 0, z: 0 },
    detachOnTrigger: true,
    count: 4,
    maxBursts: 2,
    durationTicks: 30,
    alphaCurve: { x: 0, y: 1, z: 0 },
  });
  const source: EffectSource = {
    version: 'effect-source/1',
    effectId: 'effect:neutral',
    name: 'Neutral effect',
    ticksPerSecond: 60,
    durationTicks: 60,
    layers: [
      {
        id: 'layer:smoke',
        delayTicks: 0,
        meshResourceId: base.content.assets[0].id,
        offset: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        orientToNormal: true,
        burst,
      },
    ],
    audio: [
      {
        id: 'cue:impact',
        delayTicks: 2,
        clipResourceId: 'audio:neutral',
        volume: 0.8,
        referenceDistance: 2,
        maximumDistance: 100,
      },
    ],
    lights: [
      {
        id: 'light:flash',
        delayTicks: 0,
        durationTicks: 6,
        offset: { x: 0, y: 0, z: 0 },
        light: { color: '#ffb050', intensity: 2, radius: 3 },
        intensityCurve: { x: 1, y: 0.5, z: 0 },
      },
    ],
    preview: { sampleTicks: [0, 6, 30, 60] },
  };
  const wave = Buffer.alloc(44 + 2400 * 2);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(24000, 24);
  wave.writeUInt32LE(48000, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(wave.length - 44, 40);
  const audio: SharedAssetRecord = {
    id: 'audio:neutral',
    kind: 'audio',
    status: 'ready',
    path: 'assets/neutral.wav',
    mime: 'audio/wav',
    bytes: wave.length,
    sha256: hash(wave),
  };
  const files = new Map(base.files);
  files.delete(base.sourcePath);
  files.set(sourcePath, json(source));
  files.set(audio.path, wave);
  const content: SharedAssetContent = {
    kind: 'effect',
    resourceId: source.effectId,
    effect: {
      version: 'shared-effect-package/1',
      sourcePath,
      sourceHash: hash(files.get(sourcePath)!),
    },
    assets: [base.content.assets[0], audio],
    files: [],
    payloadBytes: 0,
    sourceGuards: [],
    provenance: [],
    sourceProject: null,
  };
  const refresh = () => {
    content.files = [...files].map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: hash(bytes),
    }));
    content.payloadBytes = [...files.values()].reduce(
      (sum, bytes) => sum + bytes.length,
      0,
    );
    content.effect!.sourceHash = hash(files.get(sourcePath)!);
  };
  refresh();
  return { content, files, source, sourcePath, modelPath, refresh };
}
