import type { ImportedModelGeometry } from './model-geometry.ts';
import type { PreparedAnimationPlaybackSource } from './animation-source.ts';

/** Read-only, source-version-bound preparation. Playback never re-reads the candidate. */
export type AssetCandidatePreviewAnimation = {
  source: PreparedAnimationPlaybackSource;
  meshResourceId: string;
  /** World-space bind pose used only for initial/reset camera framing. */
  bounds: NonNullable<ImportedModelGeometry['geometry']['bounds']>;
  clips: { id: string; name: string }[];
  parts: {
    partId: string;
    sourcePartId: string;
    kind: 'skin' | 'node';
    bindingId: string;
    boneIds: string[];
    vertexBytes: Uint8Array<ArrayBuffer>;
    vertexCount: number;
  }[];
};

/** Read-only candidate inspection. No selection, import or provider execution. */
export type AssetCandidateModelPreviewRequest = {
  requestId: string;
  jobId: string;
  candidateId: string;
  expectedSha256: string;
};

export type AssetCandidateModelPreview = {
  requestId: string;
  jobId: string;
  candidateId: string;
  sha256: string;
  surface?: import('./model-surface.ts').ModelSurfaceReport;
  model: {
    draw: ImportedModelGeometry;
    animation?: AssetCandidatePreviewAnimation;
    images: {
      sha256: string;
      mimeType: string;
      width: number;
      height: number;
      decodedBytes: number;
      hasTransparency: boolean;
      bytes: Uint8Array<ArrayBuffer>;
    }[];
  };
  reference?: { path: string; sha256: string; dataUrl: string };
  /** Reference-image failure does not invalidate independently verified model bytes. */
  referenceError?: string;
};
