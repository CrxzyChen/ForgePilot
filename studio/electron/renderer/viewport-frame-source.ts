import type { RuntimeRenderSnapshot } from '../../contracts/runtime-session-protocol.ts';
import { frozenData } from '../../resource-validation/native-immutable-data.ts';

/** A mounted viewport owns one committed frame and one React content version. */
export function createViewportFrameSource(initial: RuntimeRenderSnapshot, initialInputRevision?: string) {
  let frame = initial;
  let inputRevision = initialInputRevision;
  let content = { ...initial };
  const contents = new Set<() => void>();
  const frames = new Set<() => void>();
  return {
    getFrame: () => frame,
    getInputRevision: () => inputRevision,
    getContentSnapshot: () => content,
    subscribeContent(this: void, listener: () => void) {
      contents.add(listener);
      return () => { contents.delete(listener); };
    },
    subscribeFrames(this: void, listener: () => void) {
      frames.add(listener);
      return () => { frames.delete(listener); };
    },
    publish(next: RuntimeRenderSnapshot, nextInputRevision?: string) {
      const unchanged = inputRevision === nextInputRevision && content.payload === next.payload &&
        content.protocolVersion === next.protocolVersion && content.kind === next.kind &&
        content.sessionId === next.sessionId && content.generation === next.generation &&
        content.correlationId === next.correlationId && frozenData(next.payload);
      frame = next;
      inputRevision = nextInputRevision;
      if (!unchanged) {
        // A mutable caller may reuse even the envelope; always issue a new version.
        content = { ...next };
        for (const listener of contents) listener();
      }
      for (const listener of frames) listener();
    },
  };
}

export type ViewportFrameSource = ReturnType<typeof createViewportFrameSource>;
