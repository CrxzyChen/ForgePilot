export type NativeCommitFrontier = {
  version: 'studio-native-commit-frontier/1';
  session: string;
  revision: string;
  committedThrough: number;
  status: 'OPEN' | 'COMPLETE' | 'TRUNCATED' | 'INVALID';
};
export type NativeCommitLedgerReport = {
  version: 'studio-native-commit-ledger/1';
  session: string;
  revision: string;
  beforeTick: number;
  afterTick: number;
  commits: Array<{ tick: number; simulationMs: number }>;
  capacity: 43200;
  omitted: number;
  failure: string | null;
  closed: boolean;
  status: NativeCommitFrontier['status'];
  completionClock: NativeCommitCompletionClockReport;
};
export type NativeCommitCompletionClockReport = {
  version: 'studio-native-commit-clock/1';
  sourceVersion: 'native-session-timing-clock/1';
  origin: 'NATIVE_SESSION_TIMING_ENABLED';
  status: NativeCommitFrontier['status'];
  failure: string | null;
  received: boolean;
  capacity: 43200;
  omitted: number;
  commits: Array<{ tick: number; completedAtNs: string }>;
};
export type NativeCommitObservation = Omit<NativeCommitFrontier, 'version'> & {
  version: 'studio-commit-observation/1';
  cutId: number;
};
/** Optional native-host observation extension; the general projection and game
 * SDK contract remain unchanged. Validate metadata with its dedicated schema. */
export type NativeObservedRenderSnapshot = import('./runtime-session-protocol.ts').RuntimeRenderSnapshot &
  Readonly<{ commitObservation?: NativeCommitObservation }>;
/** Trusted host composition port, never serialized project or SDK arguments. */
export type NativeStudioCommitCollection = {
  version: 'studio-commit-collection/1';
  retired(report: NativeCommitLedgerReport | undefined): void;
};
