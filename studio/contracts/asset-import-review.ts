/** Native desktop review of one exact candidate import. Never an agent approval tool. */
export type AssetImportReviewRequest = {
  requestId: string;
  jobId: string;
  candidateId: string;
  expectedSha256: string;
};

export type AssetImportReview = {
  version: 'asset-import-review/1';
  requestId: string;
  reviewId: string;
  jobId: string;
  candidateId: string;
  sha256: string;
  outputName: string;
  summary: string;
  expiresAt: string;
  proposalHash: string;
  baseFingerprint: string;
  scopeHash: string;
  /** An earlier proposal may be reused without replaying its former selection. */
  existingChangeSetId?: string;
  /** Complete materialized file scope, including manifest, provenance and dependencies. */
  files: Array<{
    path: string;
    action: 'add' | 'replace' | 'delete';
    beforeHash: string | null;
    afterHash: string | null;
  }>;
  warnings: string[];
};

export type AssetImportReviewConfirm = {
  reviewId: string;
  jobId: string;
  candidateId: string;
  expectedSha256: string;
  scopeHash: string;
};

export type AssetImportReviewCancel = {
  requestId: string;
  reviewId?: string;
};
