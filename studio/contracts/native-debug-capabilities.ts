/** Host tooling discovery, separate from guest Game SDK operations. */
import {SCRIPT_DEBUG_COMMANDS,SCRIPT_DEBUG_VERSION} from './script-debug.ts';
export const NATIVE_DEBUG_UNAVAILABLE = Object.freeze([
  'runtime.hot_reload', 'debug.breakpoint.set', 'debug.breakpoint.remove',
  'debug.watch.set', 'debug.watch.remove',
]);
export const NATIVE_DEBUG_CAPABILITIES = Object.freeze({
  version: 'native-debug-capabilities/1',
  preview: Object.freeze(['player.preview.start','player.preview.status','player.preview.pause','player.preview.resume','player.preview.step','player.preview.restart','player.preview.stop']),
  controlled: Object.freeze(['runtime.start','runtime.pause','runtime.resume','runtime.step_tick','runtime.restart','runtime.stop','runtime.input','runtime.read_trace','runtime.export_input_log']),
  replay: 'runtime.run_replay',
  sourceDebug: Object.freeze({version:SCRIPT_DEBUG_VERSION,commands:SCRIPT_DEBUG_COMMANDS,selection:'EXPLICIT_RECOMPILE_RESET',step:'NEXT_REACHED_STATEMENT',variables:'READONLY_PRIMITIVES_OPAQUE_OBJECTS',sourceChanges:'RESTART_REQUIRED'}),
  unavailable: NATIVE_DEBUG_UNAVAILABLE,
  restart: 'RECOMPILE_RESET_STATE',
  nativeFrameProfiler: 'NOT_IMPLEMENTED',
  performance: 'NOT_QUALIFIED',
  scope: 'Host controls only; not Game SDK operations. Record semantic inputs only in an explicitly selected controlled session. Replay is an independent headless run; without expected hashes comparison is NOT_RUN. Never a second live preview owner.',
});
