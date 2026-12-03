/** Pure validation of one publication against the caller's owned prior state.
 * No mutation, process access or renderer ownership lives in this module. */
import type {
  NativeUiNodeDescriptorV2,
  NativeUiNodeV2,
  NativeUiWorkV2,
  NativeUiPaintSelection,
  NativeUiPaintState,
} from "../contracts/native-ui-publication-v2.ts";
import {
  copyNativeUiPublicationV2,
  nativeUiStringBytesV2,
  sameNativeUiStyle,
  sameNativeUiTextFlow,
  NATIVE_UI_DISPLAY_BYTES,
  rejectNativeUiPublicationV2 as reject,
} from "./native-ui-publication-v2.ts";
export type NativeUiPublicationPriorV2 = Readonly<{
  presentation?: NativeUiPaintSelection;
  paint?: NativeUiPaintState;
  token: string;
  documentSha256: string;
  sequence: number | null;
  textBytes: number;
  displayBytes: number;
  observeWork: boolean;
  work: NativeUiWorkV2 | null;
  source: ReadonlyMap<
    string,
    Readonly<{ rank: number; descriptor: NativeUiNodeDescriptorV2 }>
  >;
  nodes: ReadonlyMap<string, NativeUiNodeV2>;
}>;
export function validateNativeUiPublicationTransitionV2(
  value: unknown,
  state: NativeUiPublicationPriorV2,
) {
  const p = copyNativeUiPublicationV2(value, state.presentation);
  if (p.token !== state.token || p.documentSha256 !== state.documentSha256)
    reject("identity");
  if (state.sequence !== null && p.sequence <= state.sequence)
    reject("sequence");
  if (
    p.reset
      ? p.baseSequence !== null
      : state.sequence === null || p.baseSequence !== state.sequence
  )
    reject("base sequence");
  const updates = new Map<string, NativeUiNodeV2>();
  for (const node of p.updates) {
    const source = state.source.get(node.id)?.descriptor;
    if (updates.has(node.id) || !source || !sameDescriptor(source, node))
      reject("updated source node");
    updates.set(node.id, node);
  }
  if (p.paint?.raster) {
    const raster=p.paint.raster;
    if(state.paint?.raster && raster.fontIdentity!==state.paint.raster.fontIdentity)reject('project font changed within source');
    const expected=[...updates.values()].filter(n=>n.text_style!==null);
    if(raster.runs.length!==expected.length||raster.runs.some(r=>!updates.get(r.node)?.text_style))reject('project text membership');
  }
  const removed = new Set<string>();
  for (const id of p.removed) {
    if (removed.has(id) || updates.has(id) || !state.nodes.has(id))
      reject("removed node");
    removed.add(id);
  }
  const next = (id: string) =>
    updates.get(id) ??
    (p.reset || removed.has(id) ? undefined : state.nodes.get(id));
  let count = p.reset ? 0 : state.nodes.size;
  let bytes = p.reset ? 0 : state.textBytes;
  let displayBytes = p.reset ? 0 : state.displayBytes;
  let membership = p.reset;
  if (!p.reset)
    for (const id of removed) {
      count--;
      bytes -= nativeUiStringBytesV2(state.nodes.get(id)!.text);
      displayBytes -= nativeUiStringBytesV2(state.nodes.get(id)!.text_layout?.text ?? '');
      membership = true;
    }
  for (const node of updates.values()) {
    const old = p.reset ? undefined : state.nodes.get(node.id);
    if (old) {
      bytes -= nativeUiStringBytesV2(old.text);
      displayBytes -= nativeUiStringBytesV2(old.text_layout?.text ?? '');
    }
    else {
      count++;
      membership = true;
    }
    bytes += nativeUiStringBytesV2(node.text);
    displayBytes += nativeUiStringBytesV2(node.text_layout?.text ?? '');
  }
  if (count > 4096 || bytes > 65536) reject("retained capacity");
  if (!Number.isSafeInteger(displayBytes) || displayBytes < 0 || displayBytes > NATIVE_UI_DISPLAY_BYTES) reject('retained display capacity');
  if (membership) {
    if (p.order === null || p.order.length !== count)
      reject("membership order");
    const seen = new Set<string>();
    let rank = -1;
    for (const id of p.order) {
      const source = state.source.get(id);
      if (seen.has(id) || !source || source.rank <= rank || !next(id))
        reject("ordered membership");
      seen.add(id);
      rank = source.rank;
    }
  } else if (p.order !== null) reject("unchanged membership order");
  if (p.focus !== null) {
    const focused = next(p.focus);
    if (
      !focused ||
      focused.kind !== "button" ||
      !focused.enabled ||
      !focused.visible ||
      focused.clipped.width <= 0 ||
      focused.clipped.height <= 0
    )
      reject("focus");
  }
  const diagnostics = new Set<string>();
  if (p.paint) {
    if (state.paint && JSON.stringify(p.paint.theme) !== JSON.stringify(state.paint.theme))
      reject("theme changed within source");
    const id = p.paint.pressed;
    if (id !== null) {
      const pressed = next(id);
      if (!pressed || pressed.kind !== "button" || !pressed.enabled || !pressed.visible ||
          pressed.clipped.width <= 0 || pressed.clipped.height <= 0) reject("pressed");
    }
  }
  for (const diagnostic of p.diagnostics) {
    if (diagnostic.node !== null && !state.source.has(diagnostic.node))
      reject("diagnostic node");
    const key = JSON.stringify([
      diagnostic.code,
      diagnostic.node,
      diagnostic.codepoint,
    ]);
    if (diagnostics.has(key)) reject("duplicate diagnostic");
    diagnostics.add(key);
  }
  if (state.observeWork !== !!p.work) reject("observation selection");
  if (p.work) {
    if (p.work.maxVisibleNodes < count) reject("retained peak");
    if (state.work)
      for (const key of [
        "layoutNodes",
        "stateNodes",
        "rangeSelections",
        "maxVisibleNodes",
      ] as const)
        if (p.work[key] < state.work[key]) reject("counter regression");
  }

  return { publication: p, updates, removed, textBytes: bytes, displayBytes };
}

function sameDescriptor(
  source: NativeUiNodeDescriptorV2,
  node: NativeUiNodeV2,
): boolean {
  return (
    source.kind === node.kind &&
    sameNativeUiStyle(source.style,node.style) &&
    (source.text_style === null
      ? node.text_style === null
      : node.text_style !== null &&
        source.text_style.size === node.text_style.size &&
        source.text_style.align === node.text_style.align &&
        sameNativeUiTextFlow(source.text_style.flow, node.text_style.flow)) &&
    (source.image === null
      ? node.image === null
      : node.image !== null &&
        source.image.resource === node.image.resource &&
        source.image.fit === node.image.fit)
  );
}
