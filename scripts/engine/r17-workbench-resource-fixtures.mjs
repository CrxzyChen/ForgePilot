import { modelPng } from '../fixtures/model-png.ts';
import { exportModelGlb } from '../../studio/model/model-glb.ts';

export function resourceFixtures() {
  const samples = 16000,
    wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    wav.writeInt16LE(
      Math.round(10000 * Math.sin((2 * Math.PI * 440 * i) / 16000)),
      44 + i * 2,
    );
  const recipe = {
    schemaVersion: '1.0.0',
    generatorVersion: 'forgepilot-static-1',
    modelId: 'model:resource-review',
    name: 'Neutral box',
    units: 'meters',
    coordinateSystem: 'right-handed-y-up',
    parameters: [],
    materials: [
      { id: 'material:plain', name: 'Plain', baseColor: [0.5, 0.5, 0.5, 1] },
    ],
    parts: [
      {
        id: 'part:box',
        name: 'Box',
        parentId: null,
        materialId: 'material:plain',
        geometry: { kind: 'box', size: [1, 1, 1] },
        transform: {
          translation: [0, 0, 0],
          rotation: [0, 0, 0, 1],
          scale: [1, 1, 1],
        },
      },
    ],
  };
  return [
    {
      name: 'review.png',
      kind: 'image',
      bytes: modelPng(128, 255, 96, [30, 160, 210], (x, y) =>
        x < 64 ? [30, 160, 210] : y < 48 ? [220, 90, 60] : [80, 180, 100],
      ),
    },
    { name: 'review.wav', kind: 'audio', bytes: wav },
    {
      name: 'review.glb',
      kind: 'model',
      bytes: exportModelGlb(JSON.stringify(recipe)).bytes,
    },
  ];
}
