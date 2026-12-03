import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { useSceneSocketPreview } from '../../studio/electron/renderer/use-scene-socket-preview.ts';
import '../../studio/electron/renderer/styles.css';
import type { SceneDocument } from '../../studio/contracts/scene-documents.ts';
import type { RuntimeRenderSnapshot } from '../../studio/contracts/runtime-session-protocol.ts';
let setInput: (v: {
  path: string;
  scene: SceneDocument;
  snapshot: RuntimeRenderSnapshot;
  refresh: number;
}) => void;
const pending: ((result: unknown) => void)[] = [];
let current: ReturnType<typeof useSceneSocketPreview>;
export function mount(input: Parameters<typeof setInput>[0]) {
  Object.defineProperty(window, 'aiGameStudio', {
    value: {
      workspace: {
        execute: () => new Promise((resolve) => pending.push(resolve)),
      },
    },
  });
  function Harness() {
    const [value, setValue] = useState(input);
    const preview = useSceneSocketPreview(
      value.path,
      value.scene,
      value.snapshot,
      value.refresh,
    );
    useEffect(() => {
      setInput = setValue;
      current = preview;
    }, [preview]);
    return (
      <div
        className="scene-canvas"
        style={{ height: 300 }}
        data-state={preview.status}
      >
        <div
          className="scene-socket-status"
          role={preview.status === 'error' ? 'alert' : 'status'}
        >
          <span>{preview.error ?? preview.status}</span>
          {preview.status === 'error' && (
            <button
              onClick={() => setValue({ ...value, refresh: value.refresh + 1 })}
            >
              刷新挂点预览
            </button>
          )}
        </div>
      </div>
    );
  }
  createRoot(document.body).render(<Harness />);
}
const wait = async (check: () => boolean) => {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw Error('State timeout');
};
function check(ok: unknown, label: string) {
  if (!ok) throw Error(label);
}
export async function exercise(
  input: Parameters<typeof setInput>[0],
  data: unknown,
) {
  await wait(() => pending.length === 1);
  check(
    current.status === 'loading' && !current.snapshot,
    'No fallback during load',
  );
  const first = pending.shift()!;
  setInput({ ...input, path: 'scenes/other.game.json' });
  await wait(() => pending.length === 1);
  first({ ok: true, value: { data } });
  await new Promise((r) => setTimeout(r, 30));
  check(current.status === 'loading', 'Late old result discarded');
  pending.shift()!({ ok: false, error: { message: 'resource changed' } });
  await wait(() => current.status === 'error');
  check(!current.snapshot, 'No stale error frame');
  setInput({ ...input, refresh: 1 });
  await wait(() => pending.length === 1);
  pending.shift()!({ ok: true, value: { data } });
  await wait(() => current.status === 'ready');
  const snapshot = current.snapshot!;
  const owner = (data as { owners: { objectId: string }[] }).owners[0].objectId;
  const moved = {
    ...input.snapshot,
    payload: {
      ...input.snapshot.payload,
      drawables: input.snapshot.payload.drawables.map((d) =>
        d.objectId === owner
          ? {
              ...d,
              transform3d: {
                ...d.transform3d!,
                position: [
                  d.transform3d!.position[0] + 5,
                  d.transform3d!.position[1],
                  d.transform3d!.position[2],
                ] as const,
              },
            }
          : d,
      ),
    },
  };
  setInput({ ...input, snapshot: moved, refresh: 1 });
  await wait(() => current.snapshot !== snapshot);
  check(pending.length === 0, 'Drag must not read resources');
  const id = (data as { attachments: { objectId: string }[] }).attachments[0]
    .objectId;
  check(
    Math.abs(
      current.snapshot!.payload.drawables.find((d) => d.objectId === id)!
        .worldMatrix![12] -
        snapshot.payload.drawables.find((d) => d.objectId === id)!
          .worldMatrix![12] -
        5,
    ) < 1e-10,
    'Drag follower',
  );
  setInput({ ...input, refresh: 2 });
  await wait(() => pending.length === 1);
  pending.shift()!({ ok: false, error: { message: '资源版本已变化' } });
  await wait(() => current.status === 'error');
  const button = document.querySelector('button')!;
  button.focus();
  check(document.activeElement === button, 'Keyboard focus');
  const style = getComputedStyle(button);
  check(parseFloat(style.fontSize) <= 12, 'Compact control');
  return {
    status: 'PASS',
    fontSize: style.fontSize,
    lateResponse: true,
    drag: true,
    error: true,
  };
}
