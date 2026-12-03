import type { StudioChangeSetService } from './index.ts';
import type { extractChangeSetModelImages, buildChangeSetModelGeometry, ModelReviewImageEvidencePair } from './resource-model-review.ts';
import type {
  ChangeSetFileReview,
  ChangeSetFileReviewInput,
} from '../../contracts/commands/changesets.ts';
export type ChangeSetPreviewInput = {
  kind: 'changeset-preview';
  inverse?: boolean;
  previewDirectory?: string;
  projectRoot: string;
  kernelCliPath: string;
  inspectorExecutable: string;
  requestId: string;
  proposal: Parameters<StudioChangeSetService['propose']>[0];
};

export type ChangeSetPreviewOutput = {
  kind: 'changeset-preview';
  requestId: string;
  proposal: ReturnType<StudioChangeSetService['prepareProposal']>;
};

export type ChangeSetApprovalInput = Omit<ChangeSetPreviewInput, 'kind' | 'proposal' | 'inverse'> & {
  kind: 'changeset-approval';
  changeId: string;
  expectedProposalHash: string;
  selectedOperationIds?: string[];
};
export type ChangeSetApprovalOutput = {
  kind: 'changeset-approval';
  requestId: string;
  prepared: ReturnType<StudioChangeSetService['prepareOrdinaryApproval']>;
};

export type ChangeSetFileReviewWorkerInput = Omit<
  ChangeSetPreviewInput,
  'kind' | 'proposal' | 'inverse'
> & {
  kind: 'changeset-file-review';
  review: ChangeSetFileReviewInput;
};
export type ChangeSetFileReviewWorkerOutput = {
  kind: 'changeset-file-review';
  requestId: string;
  review: ChangeSetFileReview;
};

export type ChangeSetResourceBytesInput = Omit<
  ChangeSetFileReviewWorkerInput,
  'kind'
> & { kind: 'changeset-resource-bytes' };
export type ChangeSetResourceBytesOutput = {
  kind: 'changeset-resource-bytes';
  requestId: string;
  review: ChangeSetFileReviewInput & {
    before: {
      side: 'before';
      fileHash: string | null;
      bytes: Uint8Array | null;
    };
    after: { side: 'after'; fileHash: string | null; bytes: Uint8Array | null };
  };
};

export type ChangeSetResourceModelImagesInput = Omit<ChangeSetResourceBytesInput, 'kind'> & { kind: 'changeset-resource-model-images' };
export type ChangeSetResourceModelGeometryInput = Omit<ChangeSetResourceBytesInput, 'kind'> & { kind: 'changeset-resource-model-geometry'; evidence: ModelReviewImageEvidencePair };
export type ChangeSetResourceModelImagesOutput = { kind: 'changeset-resource-model-images'; requestId: string; review: ReturnType<typeof extractChangeSetModelImages> };
export type ChangeSetResourceModelGeometryOutput = { kind: 'changeset-resource-model-geometry'; requestId: string; review: ReturnType<typeof buildChangeSetModelGeometry> };
