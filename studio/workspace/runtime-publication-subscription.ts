import {
  applyRuntimePublication,
  createRuntimeRenderPayloadOwner,
  runtimePublicationCursor,
  validateRuntimePublicationOrder,
  isStaleRuntimePublicationError,
  type RuntimePublicationCursor,
} from "./native-runtime-publication.ts";
import type { RuntimePublicationDelivery } from "./native-runtime-controller-transport.ts";
import type { RuntimeSessionSummary } from "./workspace-types.ts";

/** A subscription owns its baseline; command snapshots cannot change that baseline. */
export function subscribeRuntimePublications(
  listen: (
    listener: (update: RuntimePublicationDelivery) => void,
  ) => () => void,
  refresh: () => Promise<unknown>,
  publish: (runtime: RuntimeSessionSummary) => void,
  ownership?: "message-port-transfer/1",
) {
  let previous: RuntimeSessionSummary | undefined;
  let cursor: RuntimePublicationCursor | undefined;
  let acceptedRender: { kind: string; baseSequence?: number } | undefined;
  const ownRenderPayload = createRuntimeRenderPayloadOwner(ownership);
  let active = true,
    requested = false,
    needsRefresh = false;
  const request = () => {
    if (!active || requested) return;
    requested = true;
    needsRefresh = false;
    void refresh()
      .catch(() => {})
      .finally(() => {
        requested = false;
        // Preserve invalidations received while this request owned the guard.
        // Rejection alone is not a reason to retry indefinitely.
        if (needsRefresh) request();
      });
  };
  const unsubscribe = listen((update) => {
    if (!active) return;
    let next: RuntimeSessionSummary;
    try {
      const duplicate = validateRuntimePublicationOrder(cursor, update.runtime);
      if (
        duplicate &&
        previous &&
        (update.render.kind === "replace" ||
          (update.render.kind === "reuse" &&
            acceptedRender?.kind === update.render.kind &&
            acceptedRender.baseSequence === update.render.baseSequence))
      )
        return;
      next = applyRuntimePublication(previous, update, ownership);
      const snapshot = next.renderSnapshot;
      if (snapshot) {
        const payload = ownRenderPayload(snapshot.payload);
        if (payload !== snapshot.payload)
          next = { ...next, renderSnapshot: { ...snapshot, payload } };
      }
    } catch (error) {
      // Reject old results without discarding a valid baseline or requesting again.
      if (isStaleRuntimePublicationError(error)) return;
      previous = undefined;
      needsRefresh = true;
      request();
      return;
    }
    if (next === previous) return;
    previous = next;
    acceptedRender = {
      kind: update.render.kind,
      ...(update.render.kind === "replace"
        ? {}
        : { baseSequence: update.render.baseSequence }),
    };
    if (next.generation !== undefined) cursor = runtimePublicationCursor(next);
    needsRefresh = false;
    // A notification may arrive before the refresh acknowledgement. Only the
    // request's finally owns releasing the single-flight guard.
    publish(next);
  });
  request();
  return () => {
    active = false;
    needsRefresh = false;
    previous = undefined;
    cursor = undefined;
    unsubscribe();
  };
}
