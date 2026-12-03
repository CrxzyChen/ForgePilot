import type { EnvironmentPreset } from './environment-preset.ts';
import type { MaterialSource } from './material-source.ts';
import type { ImportedModelGeometry } from './model-geometry.ts';
/** Bounded authoring previews; live GPU state is not part of this protocol. */
export type SharedAssetPreview =
  | { kind: 'native-water-model'; name: string; dataUrl: string }
  | {
      kind: 'effect';
      name: string;
      identity: {
        libraryId: string;
        assetId: string;
        revision: number;
        releaseHash: string;
        resourceId: string;
        sourceHash: string;
        bindingHash: string;
        recipeHash: string;
      };
      ticksPerSecond: 60;
      durationTicks: number;
      audio: { playback: 'NOT_PLAYED'; cueCount: number };
      samples: {
        index: number;
        tick: number;
        width: 960;
        height: 540;
        snapshotHash: string;
        observationHash: string;
        burstEmissionCount: number;
        dataUrl: string;
      }[];
    }
  | {
      kind: 'animation';
      name: string;
      identity: {
        libraryId: string;
        assetId: string;
        revision: number;
        releaseHash: string;
        resourceId: string;
        sourceHash: string;
        skinId: string;
        meshResourceId: string;
        clipId: string;
      };
      ticksPerSecond: number;
      clips: { id: string; durationTicks: number }[];
      samples: {
        index: number;
        positionTick: number;
        width: 960;
        height: 540;
        sourceHash: string;
        stateHash: string;
        dataUrl: string;
      }[];
    }
  | {
      kind: 'environment';
      preset: EnvironmentPreset;
      samples: Array<{ tick: number; hour: number; dataUrl: string }>;
    }
  | {
      kind: 'audio';
      identity: {
        libraryId: string;
        assetId: string;
        revision: number;
        releaseHash: string;
        resourceId: string;
        fileHash: string;
      };
      name: string;
      mime: 'audio/wav';
      bytes: number;
      metadata: {
        sampleRate: number;
        channels: number;
        frames: number;
        decodedBytes: number;
      };
      dataUrl: string;
      inspection?: undefined;
      material?: undefined;
      draw?: undefined;
      images?: undefined;
    }
  | {
      kind: 'texture';
      inspection: {
        mimeType: string;
        width: number;
        height: number;
        decodedBytes: number;
        hasTransparency: boolean;
        sha256: string;
      };
      dataUrl: string;
      identity?: undefined;
      name?: undefined;
      mime?: undefined;
      bytes?: undefined;
      metadata?: undefined;
      material?: undefined;
      draw?: undefined;
      images?: undefined;
    }
  | {
      kind: 'material';
      material: MaterialSource;
      identity?: undefined;
      name?: undefined;
      mime?: undefined;
      bytes?: undefined;
      metadata?: undefined;
      dataUrl?: undefined;
      inspection?: undefined;
      draw?: undefined;
      images?: undefined;
    }
  | {
      kind: 'model';
      draw: ImportedModelGeometry;
      images: {
        sha256: string;
        mimeType: string;
        width: number;
        height: number;
        decodedBytes: number;
        hasTransparency: boolean;
        bytes: Uint8Array<ArrayBuffer>;
      }[];
      identity?: undefined;
      name?: undefined;
      mime?: undefined;
      bytes?: undefined;
      metadata?: undefined;
      dataUrl?: undefined;
      inspection?: undefined;
      material?: undefined;
    };
