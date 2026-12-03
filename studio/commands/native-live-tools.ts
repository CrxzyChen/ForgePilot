import { NATIVE_PREVIEW_COMMANDS } from '../contracts/native-preview.ts';
import {SCRIPT_DEBUG_COMMANDS} from '../contracts/script-debug.ts';
import { PLAYER_DIAGNOSTIC_COMMANDS } from './player-diagnostic-commands.ts';
import { NATIVE_UI_COMMANDS } from './native-ui-commands.ts';
export const NATIVE_LIVE_TOOLS = new Set<string>([
  ...SCRIPT_DEBUG_COMMANDS,
  ...NATIVE_UI_COMMANDS,
  ...PLAYER_DIAGNOSTIC_COMMANDS,
  ...NATIVE_PREVIEW_COMMANDS,
  'runtime.run',
  'runtime.read_state',
  'runtime.connection.describe',
  'runtime.read_trace',
  'runtime.read_costs',
  'runtime.stop',
  'runtime.pause',
  'runtime.resume',
  'runtime.restart',
  'runtime.input',
  'runtime.step_tick',
  'runtime.advance_ticks',
  'runtime.switch_scene',
]);
