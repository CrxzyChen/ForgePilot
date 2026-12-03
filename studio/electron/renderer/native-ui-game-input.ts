import type { NativeUiInputEvent, NativeUiInputReply } from './native-ui-input.ts';

/** Only input not owned by UI reaches gameplay. A release always retires a
 * gameplay press, even if UI acquired focus between the two events. */
export class NativeUiGameInput {
  readonly #held = new Set<string>();
  #pointer = false;
  constructor(
    readonly key: (code: string, pressed: boolean) => void,
    readonly click: (point: [number, number]) => void,
  ) {}
  gameKey = (code: string, pressed: boolean) => {
    if (pressed) {
      if (this.#held.has(code)) return;
      this.#held.add(code);
    } else if (!this.#held.delete(code)) return;
    this.key(code, pressed);
  };
  deliver = (event: NativeUiInputEvent, reply: NativeUiInputReply) => {
    const consumed = reply.routed.consumed;
    if (event.type === 'pointer_down') this.#pointer = !consumed;
    if (event.type === 'pointer_up') {
      const click = this.#pointer && !consumed;
      this.#pointer = false;
      if (click) this.click(event.point);
    }
    if (event.type === 'key_down' || event.type === 'key_up') {
      const code = { tab: 'Tab', enter: 'Enter', space: 'Space' }[event.key];
      if (event.type === 'key_up') this.gameKey(code, false);
      else if (!consumed) this.gameKey(code, true);
    }
  };
  reset = () => {
    this.#pointer = false;
    for (const code of this.#held) this.gameKey(code, false);
  };
}
