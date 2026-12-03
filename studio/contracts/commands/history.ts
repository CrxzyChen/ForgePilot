export type WorkspaceHistorySummary = {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  transactionCount: number;
};

export interface HistoryCommandInputs {
  'history.undo': Record<string, never>;
  'history.redo': Record<string, never>;
}

/** Mutations have no domain payload. The workspace adapter adds a fresh snapshot. */
export interface HistoryCommandResults {
  'history.undo': void;
  'history.redo': void;
}

export type HistoryCommand = keyof HistoryCommandInputs;
