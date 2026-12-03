export type NativeUiInputEvent =
  | { type: 'wheel'; point: [number, number]; delta: number; unit: 0 | 1 | 2 }
  | { type: 'pointer_down' | 'pointer_up'; point: [number, number] }
  | { type: 'key_down'; key: 'tab' | 'enter' | 'space'; shift: boolean }
  | { type: 'key_up'; key: 'tab' | 'enter' | 'space' }
  | { type: 'blur' };
export type NativeUiInputReply = {
  sequence?: number;
  routed: { consumed: boolean; activated: string | null };
  focus: string | null;
  layout?: unknown[];
};

export type NativeUiStatePatch = { text?: string; visible?: boolean; enabled?: boolean };
export type NativeUiStateReply = { sequence?: number; revision: number; changed: string[]; visited: number; nodes: unknown[]; focus: string | null };

export type NativeUiStatePublication = {
  version: 'native-ui-publication/1';
  token: string;
  sequence: number;
  updates: Array<{sequence: number; node: unknown}>;
  focus: string | null;
};
