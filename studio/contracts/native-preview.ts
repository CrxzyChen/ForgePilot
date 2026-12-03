import type { NativeGameTerminal } from './native-game-host.ts';
import type { RenderQuality } from './render-quality.ts';
export const NATIVE_PREVIEW_COMMANDS = [
  'player.preview.start',
  'player.preview.status',
  'player.preview.pause',
  'player.preview.resume',
  'player.preview.step',
  'player.preview.restart',
  'player.preview.stop',
] as const;
export type NativePreviewStatus = {
  diagnostics?: import('./native-preview-diagnostics.ts').NativePreviewDiagnostics;
  version: 'native-preview/1';
  owner: string | null;
  status:
    | 'idle'
    | 'preparing'
    | 'running'
    | 'paused'
    | 'stopping'
    | 'stopped'
    | 'failed';
  tick: number;
  scene: string | null;
  projectRevision: string | null;
  requestedQuality: RenderQuality | null;
  renderQuality: RenderQuality | null;
  error: string | null;
  forced: boolean;
  overloadObserved: boolean;
  processRetired: boolean;
  terminal: NativeGameTerminal | null;
};
