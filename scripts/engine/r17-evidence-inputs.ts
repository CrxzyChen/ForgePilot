export type R17Fixture = {
  version: string;
  presets: Array<{ preset: '2d' | '3d' | 'mixed'; root: string; sourceHashes: Record<string, string> }>;
};
export type R17BundledLaunch = {
  version: string;
  root: string;
  server: string;
  files: string[];
  hashes: Record<string, string>;
  sources: Record<string, string>;
  env: Record<string, string>;
};
export type R17NativeState = {
  sessionId: string;
  generation: number;
  tick: number;
  status: string;
  nativeInputRecording?: unknown;
};
