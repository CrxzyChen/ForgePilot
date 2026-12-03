import type { ChangeSetCapacity } from '../changeset-capacity.ts';

export type StudioChangeOperation = {
  id: string;
  command: string;
  input: Record<string, unknown>;
  description: string;
};

export type StudioFileDiff = {
  path: string;
  beforeHash: string | null;
  afterHash: string | null;
  beforeText: string | null;
  afterText: string | null;
};

export type StudioChangeSetStatus =
  | 'awaitingApproval'
  | 'approved'
  | 'applied'
  | 'tested'
  | 'failed'
  | 'rolledBack'
  | 'rejected';

export type StudioChangeSet = {
  schemaVersion: '1.0.0';
  /** Included in proposal and approval identity. Missing retains original limits. */
  capacity?: ChangeSetCapacity;
  /** Missing means the original aggregate-diff admission contract. */
  reviewProtocol?: 'changeset-review/2';
  id: string;
  summary: string;
  createdAt: string;
  status: StudioChangeSetStatus;
  baseFingerprint: string;
  proposalHash: string;
  operations: StudioChangeOperation[];
  selectedOperationIds: string[];
  files: StudioFileDiff[];
  approval: null | {
    contentHash: string;
    approvedAt: string;
    authority?: {
      kind: 'goal-policy' | 'project-policy' | 'delegated-review' | 'codex';
      grantId: string;
      proposalHash: string;
    };
  };
  testResult: null | {
    ok: boolean;
    testedAt: string;
    diagnostics: unknown;
  };
  error: string | null;
  transactionId?: string;
  compensation?: {
    status: 'completed' | 'conflict';
    transactionId?: string;
    error?: string;
  };
  /** Reviewer-owned evidence; readable by Copilot, never an approval grant. */
  rejectionFeedback?: {
    schemaVersion: '1.0.0';
    id: string;
    proposalHash: string;
    reason: string;
    recordedAt: string;
  };
};

export type ChangeSetProposalInput = {
  /** Trusted host/worker selection, not accepted from command arguments. */
  capacity?: ChangeSetCapacity;
  /** Internal host/worker selection, not an unvalidated MCP argument. */
  reviewProtocol?: 'changeset-review/2';
  summary: string;
  operations: Array<{
    command: string;
    input?: Record<string, unknown>;
    description?: string;
  }>;
};

export type ChangeSetRollbackProposalInput = {
  id: string;
  expectedProposalHash: string;
  summary: string;
};

export type ChangeSetSummary = Omit<
  StudioChangeSet,
  'operations' | 'files' | 'testResult'
> & {
  operations: Array<
    Pick<StudioChangeOperation, 'id' | 'command' | 'description'>
  >;
  files: Array<Pick<StudioFileDiff, 'path' | 'beforeHash' | 'afterHash'>>;
  testResult: { ok: boolean; testedAt: string; detailsAvailable: true } | null;
  detailTool: { name: 'change.read'; arguments: { id: string } };
};

export interface ChangeCommandInputs {
  'change.apply': { id: string; proposalHash: string };
  'change.list': Record<string, never>;
  'change.propose': ChangeSetProposalInput;
  'change.propose_rollback': ChangeSetRollbackProposalInput;
  'change.read': { id: string };
  'change.read_file': ChangeFileReadInput;
}

/** Domain results retain full review evidence; transports may use ChangeSetSummary. */
export interface ChangeCommandResults {
  'change.apply': StudioChangeSet;
  'change.list': { changes: StudioChangeSet[] };
  'change.propose': StudioChangeSet;
  'change.propose_rollback': StudioChangeSet;
  'change.read': StudioChangeSet;
  'change.read_file': ChangeFilePage;
}

export type ChangeCommand = keyof ChangeCommandInputs;

export type ChangeFileReadInput = {
  id: string;
  proposalHash: string;
  path: string;
  side: 'before' | 'after';
  offset?: number;
  limit?: number;
};
export type ChangeFilePage = {
  /** Host-validated model 1.2 bytes; ordinary complete text keeps its 32 MiB cap. */
  authoring?: 'model-source/1.2.0';
  id: string;
  proposalHash: string;
  path: string;
  side: 'before' | 'after';
  fileHash: string | null;
  exists: boolean;
  offset: number;
  total: number;
  nextOffset: number | null;
  offsetUnit: 'utf16';
  text: string | null;
};

/** Local desktop complete-file evidence; no mutation or approval authority. */
export type ChangeSetFileReviewInput = Pick<ChangeFileReadInput, 'id' | 'proposalHash' | 'path'>;
export type ChangeSetFileReview = ChangeSetFileReviewInput & {
  before: ChangeFilePage;
  after: ChangeFilePage;
};
