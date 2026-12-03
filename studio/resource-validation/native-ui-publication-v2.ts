import {copyNativeUiProjectRaster} from './native-ui-project-raster.ts';
import type {
  NativeUiNodeDescriptorV2,
  NativeUiDiagnosticV2,
  NativeUiImageV2,
  NativeUiNodeV2,
  NativeUiPublicationV2,
  NativeUiRectV2,
  NativeUiTextStyleV2,
  NativeUiWorkV2,
  NativeUiStyle,
  NativeUiColors,
  NativeUiPaintSelection,
  NativeUiPaintState,
  NativeUiTextFlow,
  NativeUiTextLayout,
} from "../contracts/native-ui-publication-v2.ts";
import { ProjectError } from "../contracts/project.ts";

// Shared exact-value admission for the session adapter; no transport or state.
export {
  record as nativeUiRecordV2,
  array as nativeUiArrayV2,
  integer as nativeUiIntegerV2,
  work as copyNativeUiWorkV2,
};
export const copyNativeUiNodeV2 = (value: unknown, project = false): NativeUiNodeV2 => node(value, false, project);
export function rejectNativeUiPublicationV2(field: string): never {
  throw new ProjectError(
    "NATIVE_UI_PUBLICATION_INVALID",
    "Invalid UI publication: " + field,
  );
}
const reject: (field: string) => never = rejectNativeUiPublicationV2;
const parsedNativeUiValues = new WeakSet<object>();
/** Native client decoder only; never applied to a caller override. */
export function claimParsedNativeUiReplyV2<T>(value: T): T {
  if (value && typeof value === "object") parsedNativeUiValues.add(value);
  return value;
}

function record(
  value: unknown,
  fields: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    reject("record");
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null)
    reject("record prototype");
  if (parsedNativeUiValues.has(value)) {
    if (Object.keys(value).length !== fields.length) reject("record fields");
    for (const key of fields) {
      if (!Object.hasOwn(value, key)) reject("record field " + key);
      claimParsedNativeUiReplyV2((value as Record<string, unknown>)[key]);
    }
    return value as Record<string, unknown>;
  }
  if (Reflect.ownKeys(value).length !== fields.length)
    reject("record fields");
  for (const key of fields) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field || !field.enumerable || !Object.hasOwn(field, "value"))
      reject("record field " + key);
  }
  return value as Record<string, unknown>;
}
function array(value: unknown, limit: number): unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length > limit
  )
    reject("array capacity");
  // Branding descends only through admitted fresh JSON data properties.
  if (parsedNativeUiValues.has(value)) {
    for (let i = 0; i < value.length; i++) claimParsedNativeUiReplyV2(value[i]);
    return value;
  }
  if (Reflect.ownKeys(value).length !== value.length + 1)
    reject("array fields");
  for (let i = 0; i < value.length; i++) {
    const field = Object.getOwnPropertyDescriptor(value, String(i));
    if (!field || !field.enumerable || !Object.hasOwn(field, "value"))
      reject("array element");
  }
  return value;
}
export function nativeUiStringBytesV2(value: string): number {
  // Count without allocating an encoded copy on every publication. Match UTF8
  // replacement semantics for lone surrogates; string admission below still
  // rejects them. A paired surrogate consumes two UTF16 units and four bytes.
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) bytes++;
    else if (code <= 0x7ff) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff &&
             i + 1 < value.length && value.charCodeAt(i + 1) >= 0xdc00 &&
             value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}
function string(value: unknown, limit: number, nonempty = false): string {
  if (
    typeof value !== "string" ||
    value.length > limit ||
    (nonempty && !value) ||
    /\p{Cs}/u.test(value) ||
    nativeUiStringBytesV2(value) > limit
  )
    reject("string");
  return value;
}
export function nativeUiNodeIdV2(value: unknown): string {
  const result = string(value, 256, true);
  if (/\p{Cc}/u.test(result)) reject("node ID");
  return result;
}
export function nativeUiHashV2(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/u.test(value))
    reject("document hash");
  return value;
}
export function nativeUiTokenV2(value: unknown): string {
  const token = string(value, 256, true);
  if (/\p{Cc}/u.test(token)) reject("token");
  return token;
}
function integer(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    reject("safe counter");
  return value;
}
function number(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > 1e9
  )
    reject("geometry");
  return value;
}
function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") reject("boolean");
  return value;
}
function rect(value: unknown): NativeUiRectV2 {
  const row = record(value, ["x", "y", "width", "height"]);
  const result = {
    x: number(row.x),
    y: number(row.y),
    width: number(row.width),
    height: number(row.height),
  };
  if (result.width < 0 || result.height < 0) reject("rectangle size");
  number(result.x + result.width);
  number(result.y + result.height);
  return Object.freeze(result);
}
function style(value: unknown): NativeUiTextStyleV2 | null {
  if (value === null) return null;
  const row = record(value, ["size", "align", ...(typeof value === 'object' && value && Object.hasOwn(value, 'flow') ? ['flow'] : [])]);
  const size = number(row.size);
  if (
    size < 8 ||
    size > 96 ||
    (row.align !== "left" && row.align !== "center" && row.align !== "right")
  )
    reject("text style");
  return Object.freeze({
    size,
    align: row.align as NativeUiTextStyleV2["align"],
    ...(Object.hasOwn(row, 'flow') ? { flow: copyNativeUiTextFlow(row.flow) } : {}),
  });
}
export const NATIVE_UI_DISPLAY_BYTES = 196608;
export function copyNativeUiTextFlow(value: unknown): NativeUiTextFlow {
  const row = record(value, ['version', 'wrap', 'overflow', 'max_lines']);
  if (row.version !== 'native-ui-text-flow/1' || typeof row.wrap !== 'string' || !['none', 'word', 'grapheme'].includes(row.wrap) ||
      typeof row.overflow !== 'string' || !['clip', 'ellipsis'].includes(row.overflow)) reject('text flow selection');
  const max_lines = integer(row.max_lines);
  if (max_lines < 1 || max_lines > 256) reject('text flow lines');
  return Object.freeze({ version: 'native-ui-text-flow/1', wrap: row.wrap as NativeUiTextFlow['wrap'],
    overflow: row.overflow as NativeUiTextFlow['overflow'], max_lines });
}
function textLayout(value: unknown, flow: NativeUiTextFlow, project = false): NativeUiTextLayout {
  const row = record(value, ['version', 'text', 'lines', 'truncated']);
  if (row.version !== (project ? 'native-ui-text-layout/2' : 'native-ui-text-layout/1')) reject('text layout version');
  const text = string(row.text, NATIVE_UI_DISPLAY_BYTES), lines = integer(row.lines);
  if (lines > flow.max_lines || text.includes('\r') ||
      (lines === 0 ? text !== '' : text.split('\n').length !== lines)) reject('text layout lines');
  return Object.freeze({ version: project ? 'native-ui-text-layout/2' : 'native-ui-text-layout/1', text, lines, truncated: boolean(row.truncated) });
}
export function sameNativeUiTextFlow(a: NativeUiTextFlow | undefined, b: NativeUiTextFlow | undefined) {
  return (!a || !b) ? a === b : a.version === b.version && a.wrap === b.wrap &&
    a.overflow === b.overflow && a.max_lines === b.max_lines;
}
function image(value: unknown): NativeUiImageV2 | null {
  if (value === null) return null;
  const row = record(value, ["resource", "fit"]);
  const resource = string(row.resource, 256, true);
  if (
    !/^[a-z][a-z0-9_-]*:[a-z0-9][a-z0-9_./-]*$/u.test(resource) ||
    (row.fit !== "contain" && row.fit !== "stretch")
  )
    reject("image");
  return Object.freeze({ resource, fit: row.fit as NativeUiImageV2["fit"] });
}
export function validateNativeUiPaintSelection(value: unknown): NativeUiPaintSelection | undefined {
  if (value !== undefined && value !== "native-ui-paint-state/1" && value !== "native-ui-project-paint/1") reject("presentation selection");
  return value;
}
export function copyNativeUiPaintState(value: unknown, selection:NativeUiPaintSelection = "native-ui-paint-state/1"): NativeUiPaintState {
  const p = record(value, ["version", "pressed", "theme", ...(selection === "native-ui-project-paint/1" ? ["raster"] : [])]);
  if (p.version !== selection) reject("paint version");
  const t = record(p.theme, ["version", "panel", "button", "focused", "text"]);
  if (t.version !== "native-ui-theme/1") reject("theme version");
  const rgba = (value: unknown) => {
    const values = array(value, 4);
    if (values.length !== 4) reject("theme color");
    return Object.freeze(values.map(value => {
      const n = number(value);
      if (n < 0 || n > 1) reject("theme range");
      return n;
    }));
  };
  return Object.freeze({version: selection,
    ...(selection === "native-ui-project-paint/1" ? {raster:copyNativeUiProjectRaster(p.raster)} : {}),
    pressed: p.pressed === null ? null : nativeUiNodeIdV2(p.pressed),
    theme: Object.freeze({version: "native-ui-theme/1", panel: rgba(t.panel),
      button: rgba(t.button), focused: rgba(t.focused), text: rgba(t.text)})});
}
export function copyNativeUiStyle(value: unknown): NativeUiStyle {
  const row=record(value,['normal','focused','pressed','disabled','border_width','padding']);
  const vector=(v:unknown,max:number)=>{const a=array(v,4);if(a.length!==4)reject('style vector');return Object.freeze(a.map(n=>{const x=number(n);if(x<0||x>max)reject('style range');return x;}));};
  const colors=(v:unknown):NativeUiColors=>{const c=record(v,['background','text','border']);return Object.freeze({background:vector(c.background,1),text:vector(c.text,1),border:vector(c.border,1)});};
  const width=number(row.border_width);if(width<0||width>8)reject('style border width');
  return Object.freeze({normal:colors(row.normal),focused:row.focused===null?null:colors(row.focused),pressed:row.pressed===null?null:colors(row.pressed),disabled:row.disabled===null?null:colors(row.disabled),border_width:width,padding:vector(row.padding,64)});
}
export function sameNativeUiStyle(a:NativeUiStyle|undefined,b:NativeUiStyle|undefined):boolean {
  if(!a||!b)return a===b;
  if(a.border_width!==b.border_width||a.padding.some((v,i)=>v!==b.padding[i]))return false;
  return (['normal','focused','pressed','disabled'] as const).every(state=>{
    const x=a[state],y=b[state];if(!x||!y)return x===y;
    return (['background','text','border'] as const).every(c=>x[c].every((v,i)=>Math.fround(v)===Math.fround(y[c][i]!)));
  });
}
function node(value: unknown, descriptorOnly = false, project = false): NativeUiNodeV2 {
  const row = record(value, [
    "id",
    "kind",
    "bounds",
    "clipped",
    "visible",
    "enabled",
    "text",
    "text_style",
    "image",
    ...(value && typeof value === 'object' && Object.hasOwn(value,'style') ? ['style'] : []),
    ...(!descriptorOnly && value && typeof value === 'object' && Object.hasOwn(value,'text_layout') ? ['text_layout'] : []),
  ]);
  if (
    typeof row.kind !== "string" ||
    !["panel", "button", "label", "image"].includes(row.kind)
  )
    reject("node kind");
  const text_style = style(row.text_style);
  if (!descriptorOnly && !!text_style?.flow !== Object.hasOwn(row, 'text_layout')) reject('text layout selection');
  const result: NativeUiNodeV2 = {
    id: nativeUiNodeIdV2(row.id),
    kind: row.kind as NativeUiNodeV2["kind"],
    bounds: rect(row.bounds),
    clipped: rect(row.clipped),
    visible: boolean(row.visible),
    enabled: boolean(row.enabled),
    text: string(row.text, 65536),
    text_style,
    ...(!descriptorOnly && text_style?.flow ? { text_layout: textLayout(row.text_layout, text_style.flow, project) } : {}),
    image: image(row.image),
    ...(Object.hasOwn(row,'style') ? {style: copyNativeUiStyle(row.style)} : {}),
  };
  const {
    kind,
    text,
    text_style: ts,
    image: im,
    bounds: b,
    clipped: c,
  } = result;
  if (
    (kind === "panel" && (text !== "" || ts !== null || im !== null)) ||
    ((kind === "button" || kind === "label") && (ts === null || im !== null)) ||
    (kind === "image" && (text !== "" || ts !== null || im === null))
  )
    reject("kind fields");
  if (
    (c.width > 0 && (c.x < b.x || c.width > b.x + b.width - c.x)) ||
    (c.height > 0 && (c.y < b.y || c.height > b.y + b.height - c.y))
  )
    reject("clipped bounds");
  return Object.freeze(result);
}
/** Cold source binding; only authoritative immutable presentation fields. */
export function copyNativeUiNodeDescriptorsV2(
  value: unknown,
): readonly NativeUiNodeDescriptorV2[] {
  return Object.freeze(
    array(value, 4096).map((item) => {
      const row = record(item, ["id", "kind", "text_style", "image", ...(item && typeof item==='object' && Object.hasOwn(item,'style')?['style']:[])]);
      const admitted = node({
        ...row,
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        clipped: { x: 0, y: 0, width: 0, height: 0 },
        visible: true,
        enabled: true,
        text: "",
      }, true);
      return Object.freeze({
        id: admitted.id,
        kind: admitted.kind,
        text_style: admitted.text_style,
        image: admitted.image,
        ...(admitted.style ? {style:admitted.style} : {}),
      });
    }),
  );
}
function diagnostic(value: unknown): NativeUiDiagnosticV2 {
  const row = record(value, ["code", "node", "codepoint"]);
  if (row.code !== "UI_FONT_FALLBACK" && row.code !== "UI_GLYPH_REPLACEMENT")
    reject("diagnostic code");
  const codepoint = row.codepoint === null ? null : integer(row.codepoint);
  if (
    codepoint !== null &&
    (codepoint > 0x10ffff || (codepoint >= 0xd800 && codepoint <= 0xdfff))
  )
    reject("Unicode scalar");
  return Object.freeze({
    code: row.code,
    node: row.node === null ? null : nativeUiNodeIdV2(row.node),
    codepoint,
  });
}
function work(value: unknown): NativeUiWorkV2 | null {
  if (value === null) return null;
  const row = record(value, [
    "layoutNodes",
    "stateNodes",
    "rangeSelections",
    "maxVisibleNodes",
  ]);
  const result = {
    layoutNodes: integer(row.layoutNodes),
    stateNodes: integer(row.stateNodes),
    rangeSelections: integer(row.rangeSelections),
    maxVisibleNodes: integer(row.maxVisibleNodes),
  };
  if (result.maxVisibleNodes > 4096) reject("retained peak");
  return Object.freeze(result);
}

/** Bounded owned copy. No references to mutable input objects survive admission.
 * Identity/ordering and source membership are checked by the retained receiver.
 * Byte framing belongs to the transport, before parsing this value. */
export function copyNativeUiPublicationV2(
  value: unknown,
  presentation?: NativeUiPaintSelection,
): NativeUiPublicationV2 {
  validateNativeUiPaintSelection(presentation);
  const row = record(value, [
    "version",
    "token",
    "documentSha256",
    "sequence",
    "baseSequence",
    "reset",
    "updates",
    "removed",
    "order",
    "focus",
    "diagnostics",
    "work",
    ...(presentation ? ["paint"] : []),
  ]);
  if (row.version !== "native-ui-publication/2") reject("version");
  let bytes = 0;
  let displayBytes = 0;
  const updates = array(row.updates, 4096).map((value) => {
    const item = node(value, false, presentation === "native-ui-project-paint/1");
    bytes += nativeUiStringBytesV2(item.text);
    if (bytes > 65536) reject("update text capacity");
    displayBytes += nativeUiStringBytesV2(item.text_layout?.text ?? '');
    if (displayBytes > NATIVE_UI_DISPLAY_BYTES) reject('update display capacity');
    return item;
  });
  const result: NativeUiPublicationV2 = {
    version: row.version,
    token: nativeUiTokenV2(row.token),
    documentSha256: nativeUiHashV2(row.documentSha256),
    sequence: integer(row.sequence),
    baseSequence: row.baseSequence === null ? null : integer(row.baseSequence),
    reset: boolean(row.reset),
    updates: Object.freeze(updates),
    removed: Object.freeze(array(row.removed, 4096).map(nativeUiNodeIdV2)),
    order:
      row.order === null
        ? null
        : Object.freeze(array(row.order, 4096).map(nativeUiNodeIdV2)),
    focus: row.focus === null ? null : nativeUiNodeIdV2(row.focus),
    diagnostics: Object.freeze(array(row.diagnostics, 256).map(diagnostic)),
    work: work(row.work),
    ...(presentation ? {paint: copyNativeUiPaintState(row.paint,presentation)} : {}),
  };
  return Object.freeze(result);
}
