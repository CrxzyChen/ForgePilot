/** Explicit restricted delivery; this is not the native graphics capability. */
export const WEB_PLAYER_VERSION = 'web-player/1' as const;
export const WEB_RENDERING = 'canvas-rectangles/1' as const;
export const WEB_LIMITS = Object.freeze({ packageBytes:8*1024*1024, objects:128, components:1024,
  modules:16, systems:32, inputBindings:32, inputs:256, queuedCommands:32, framePackets:1,
  saveBytes:1024*1024, saveSlots:8, wasmMemoryBytes:256*1024*1024 });
export type WebPlayerPackage = {version:typeof WEB_PLAYER_VERSION;game:string;rendering:typeof WEB_RENDERING;
  width:number;height:number;inputBindings:Record<string,string>;program:unknown};
export const WEB_SUPPORT = Object.freeze({version:'web-support/1',runtime:'ai-game-runtime',vm:'rquickjs/0.12.2',
  target:'wasm32-wasip1',worker:'dedicated-no-shared-memory',rendering:WEB_RENDERING,
  storage:'indexeddb-atomic-bytes/1',audioDevice:'gesture-unlock/1',gameAudio:'unsupported',
  text:'unsupported',ui:'unsupported',physics:'unsupported',navigation:'unsupported',network:'unsupported',
  performance:'NOT_QUALIFIED',devices:'NOT_QUALIFIED'});
