import { ProjectError } from '../contracts/project.ts';
import type { NativeStudioRuntime } from '../workspace/runtime-control-service.ts';
import type { NativeUiInputEvent } from '../contracts/native-ui-protocol.ts';

export const NATIVE_UI_COMMANDS = [
  'runtime.ui.documents',
  'runtime.ui.current',
  'runtime.ui.open_document',
  'runtime.ui.open',
  'runtime.ui.snapshot',
  'runtime.ui.patch',
  'runtime.ui.input',
  'runtime.ui.resize',
  'runtime.ui.scroll',
  'runtime.ui.close',
] as const;
function invalid(): never {
  throw new ProjectError(
    'NATIVE_UI_COMMAND_ARGUMENT',
    'Invalid native UI command arguments.',
  );
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function fields(value: Record<string, unknown>, keys: string[]) {
  if (
    Object.keys(value).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(value, k))
  )
    invalid();
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value || Buffer.byteLength(value) > 256)
    invalid();
  return value;
}
function number(value: unknown, min = 0): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < min ||
    value > 1e9
  )
    invalid();
  return value;
}
function pair(value: unknown, min = 0): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) invalid();
  return [number(value[0], min), number(value[1], min)];
}
function event(value: unknown): NativeUiInputEvent {
  const e = object(value);
  switch (e.type) {
    case 'blur':
      fields(e, ['type']);
      return { type: 'blur' };
    case 'pointer_down':
    case 'pointer_up':
      fields(e, ['type', 'point']);
      return { type: e.type, point: pair(e.point, -1e9) };
    case 'wheel':
      fields(e, ['type', 'point', 'delta', 'unit']);
      if (e.unit !== 0 && e.unit !== 1 && e.unit !== 2) invalid();
      return {
        type: 'wheel',
        point: pair(e.point, -1e9),
        delta: number(e.delta, -1e9),
        unit: e.unit,
      };
    case 'key_down':
    case 'key_up':
      fields(
        e,
        e.type === 'key_down' ? ['type', 'key', 'shift'] : ['type', 'key'],
      );
      if (e.key !== 'tab' && e.key !== 'enter' && e.key !== 'space') invalid();
      if (e.type === 'key_up') return { type: 'key_up', key: e.key };
      if (typeof e.shift !== 'boolean') invalid();
      return { type: 'key_down', key: e.key, shift: e.shift };
    default:
      return invalid();
  }
}
export async function executeNativeUiCommand(
  runtime: NativeStudioRuntime,
  command: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  switch (command) {
    case 'runtime.ui.current':
      fields(args, []);
      return runtime.uiCurrent();
    case 'runtime.ui.documents':
      fields(args, []);
      return runtime.uiDocuments();
    case 'runtime.ui.open_document':
      fields(args, ['id', 'viewport']);
      return runtime.openUiDocument(text(args.id), pair(args.viewport));
    case 'runtime.ui.open':
      fields(args, ['source', 'viewport']);
      return runtime.openUi(text(args.source), pair(args.viewport));
    case 'runtime.ui.patch': {
      fields(args, ['token', 'node', 'fields']);
      const patch = object(args.fields);
      if (!Object.keys(patch).length || Object.keys(patch).some(key => !['text','visible','enabled'].includes(key))) invalid();
      if (Object.hasOwn(patch,'text') && (typeof patch.text !== 'string' || Buffer.byteLength(patch.text) > 65536)) invalid();
      for (const key of ['visible','enabled']) if (Object.hasOwn(patch,key) && typeof patch[key] !== 'boolean') invalid();
      const token = text(args.token), node = text(args.node);
      if(runtime.ui2Owns(token))return runtime.ui2Command(token,{op:'patch',id:node,...patch});
      return runtime.uiPatch(token, node, patch);
    }
    case 'runtime.ui.snapshot':
      fields(args, ['token']);
      return runtime.ui2Owns(text(args.token)) ? runtime.ui2Command(text(args.token),{op:'snapshot'}) : runtime.uiSnapshot(text(args.token));
    case 'runtime.ui.input':
      fields(args, ['token', 'event']);
      if(runtime.ui2Owns(text(args.token))) {
        const input = event(args.event);
        return runtime.ui2Command(text(args.token),input.type==='wheel'?{op:'wheel',point:input.point,delta:input.delta,unit:input.unit}:{op:'input',event:input});
      }
      return runtime.uiInput(text(args.token), event(args.event));
    case 'runtime.ui.resize':
      fields(args, ['token', 'viewport']);
      return runtime.ui2Owns(text(args.token)) ? runtime.ui2Command(text(args.token),{op:'resize',viewport:pair(args.viewport)}) : runtime.uiResize(text(args.token), pair(args.viewport));
    case 'runtime.ui.scroll':
      fields(args, ['token', 'node', 'offset']);
      if(runtime.ui2Owns(text(args.token)))return runtime.ui2Command(text(args.token),{op:'scroll',id:text(args.node),offset:number(args.offset)});
      return runtime.uiScroll(
        text(args.token),
        text(args.node),
        number(args.offset),
      );
    case 'runtime.ui.close':
      fields(args, ['token']);
      await runtime.closeUi(text(args.token));
      return { closed: true };
    default:
      return invalid();
  }
}
