export type RuntimeSnapshotPage = {
  count: number;
  bytes: number;
  sha256: string;
  data: string;
};

export type RuntimeSnapshotPages = {
  codec: 'gzip-json-v1';
  count: number;
  pages: RuntimeSnapshotPage[];
};
export type RuntimeTestAssertion = {
  id: string;
  tick: number;
  target: { objectId: string; componentId?: string; field?: string };
  operator:
    | 'equals'
    | 'notEquals'
    | 'exists'
    | 'absent'
    | 'lessThan'
    | 'greaterThan'
    | 'fitsUiContent';
  expected?: unknown;
  compareTick?: number;
};
