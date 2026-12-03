export type PlayerSaveRequest = {
  requestId: string;
  operation: 'write' | 'read';
  slot: string;
  tick: number;
  dataVersion?: number;
  data?: unknown;
};

export type PlayerSaveReceipt = {
  requestId: string;
  slot: string;
} & (
  | { status: 'saved'; sha256: string }
  | { status: 'loaded'; dataVersion: number; data: unknown; sha256: string }
  | { status: 'missing' }
  | { status: 'failed'; code: string; message: string }
);

export type PlayerSaveReceiptInput = {
  tick: number;
  receipts: PlayerSaveReceipt[];
};
