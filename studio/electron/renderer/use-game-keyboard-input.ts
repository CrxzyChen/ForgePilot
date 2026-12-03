import { useCallback, useLayoutEffect, useRef } from 'react';

type Input = { action: string; value: number; source: 'keyboard' };

/** Track only keys accepted by this viewport; focus loss releases them once. */
export function useGameKeyboardInput(
  enabled: boolean,
  onInput: ((input: Input) => void) | undefined,
) {
  const held = useRef(new Set<string>());
  const receiver = useRef(onInput);
  useLayoutEffect(() => {
    receiver.current = onInput;
  }, [onInput]);
  const releaseAll = useCallback(() => {
    const keys = [...held.current];
    held.current.clear();
    for (const code of keys)
      receiver.current?.({
        action: `keyboard:${code}`,
        value: 0,
        source: 'keyboard',
      });
  }, []);
  // Release with the old receiver before a mode change installs new props.
  useLayoutEffect(() => {
    if (!enabled) return;
    const visibility = () => {
      if (document.hidden) releaseAll();
    };
    window.addEventListener('blur', releaseAll);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', releaseAll);
      document.removeEventListener('visibilitychange', visibility);
      releaseAll();
    };
  }, [enabled, releaseAll]);
  return {
    releaseAll,
    press(code: string) {
      if (!enabled || !receiver.current || held.current.has(code)) return;
      held.current.add(code);
      receiver.current({
        action: `keyboard:${code}`,
        value: 1,
        source: 'keyboard',
      });
    },
    release(code: string) {
      if (!held.current.delete(code)) return;
      receiver.current?.({
        action: `keyboard:${code}`,
        value: 0,
        source: 'keyboard',
      });
    },
  };
}
