import type {
  NativeUiCommandV2,
  NativeUiEventV2,
  NativeUiPatchV2,
} from "../contracts/native-ui-session-v2.ts";
import { ProjectError } from "../contracts/project.ts";
import {
  nativeUiRecordV2 as record,
  nativeUiArrayV2 as array,
  nativeUiNodeIdV2 as id,
  nativeUiStringBytesV2,
} from "./native-ui-publication-v2.ts";
const reject = (): never => {
  throw new ProjectError("NATIVE_UI_HOST_COMMAND", "Invalid UI2 command.");
};
export function copyNativeUiPairV2(
  value: unknown,
  positive = false,
): readonly [number, number] {
  const pair = array(value, 2);
  if (
    pair.length !== 2 ||
    pair.some(
      (v) =>
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        Math.abs(v) > 1e9 ||
        (positive && v < 0),
    )
  )
    return reject();
  return Object.freeze([pair[0] as number, pair[1] as number]);
}
function number(value: unknown, positive = false): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > 1e9 ||
    (positive && value < 0)
  )
    return reject();
  return value;
}
function fields(
  value: unknown,
  required: string[],
  optional: string[] = [],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return reject();
  const keys = Object.keys(value);
  if (
    required.some((k) => !keys.includes(k)) ||
    keys.some((k) => !required.includes(k) && !optional.includes(k))
  )
    return reject();
  return record(value, keys);
}
function event(value: unknown): NativeUiEventV2 {
  const row = fields(value, ["type"], ["point", "key", "shift"]);
  switch (row.type) {
    case "pointer_down":
    case "pointer_up":
      record(value, ["type", "point"]);
      return Object.freeze({
        type: row.type,
        point: copyNativeUiPairV2(row.point),
      });
    case "key_down":
    case "key_up": {
      record(
        value,
        row.type === "key_down" ? ["type", "key", "shift"] : ["type", "key"],
      );
      if (row.key !== "tab" && row.key !== "enter" && row.key !== "space")
        return reject();
      if (row.type === "key_down") {
        if (typeof row.shift !== "boolean") return reject();
        return Object.freeze({
          type: row.type,
          key: row.key,
          shift: row.shift,
        });
      }
      return Object.freeze({ type: row.type, key: row.key });
    }
    case "blur":
      record(value, ["type"]);
      return Object.freeze({ type: "blur" });
    default:
      return reject();
  }
}
function patch(value: unknown, withOp = false): NativeUiPatchV2 {
  const row = fields(value, withOp ? ["op", "id"] : ["id"], [
    "text",
    "visible",
    "enabled",
  ]);
  const result: {
    id: string;
    text?: string;
    visible?: boolean;
    enabled?: boolean;
  } = { id: id(row.id) };
  if (Object.hasOwn(row, "text")) {
    if (
      typeof row.text !== "string" ||
      row.text.length > 65536 ||
      /\p{Cs}/u.test(row.text) ||
      nativeUiStringBytesV2(row.text) > 65536
    )
      return reject();
    result.text = row.text;
  }
  for (const key of ["visible", "enabled"] as const)
    if (Object.hasOwn(row, key)) {
      if (typeof row[key] !== "boolean") return reject();
      result[key] = row[key];
    }
  return Object.freeze(result);
}
/** Detach and freeze before enqueue, so callers cannot alter deferred writes. */
export function copyNativeUiCommandV2(value: unknown): NativeUiCommandV2 {
  const row = fields(
    value,
    ["op"],
    [
      "viewport",
      "id",
      "offset",
      "point",
      "delta",
      "unit",
      "text",
      "visible",
      "enabled",
      "patches",
      "event",
      "ids",
    ],
  );
  switch (row.op) {
    case "snapshot":
      record(value, ["op"]);
      return Object.freeze({ op: row.op });
    case "observe": {
      record(value, ["op", "ids"]);
      const ids = array(row.ids, 256).map(id);
      if (new Set(ids).size !== ids.length) return reject();
      return Object.freeze({ op: row.op, ids: Object.freeze(ids) });
    }
    case "resize":
      record(value, ["op", "viewport"]);
      return Object.freeze({
        op: row.op,
        viewport: copyNativeUiPairV2(row.viewport, true),
      });
    case "scroll":
      record(value, ["op", "id", "offset"]);
      return Object.freeze({
        op: row.op,
        id: id(row.id),
        offset: number(row.offset, true),
      });
    case "wheel":
      record(value, ["op", "point", "delta", "unit"]);
      if (row.unit !== 0 && row.unit !== 1 && row.unit !== 2) return reject();
      return Object.freeze({
        op: row.op,
        point: copyNativeUiPairV2(row.point),
        delta: number(row.delta),
        unit: row.unit,
      });
    case "patch":
      return Object.freeze({ op: row.op, ...patch(row, true) });
    case "patch_batch":
    case "patch_document": {
      record(value, ["op", "patches"]);
      let bytes = 0;
      const seen = new Set<string>();
      const patches = array(
        row.patches,
        row.op === "patch_batch" ? 256 : 4096,
      ).map((value) => {
        const p = patch(value);
        bytes += nativeUiStringBytesV2(p.text ?? "");
        if (bytes > 65536 || seen.has(p.id)) return reject();
        seen.add(p.id);
        return p;
      });
      return Object.freeze({ op: row.op, patches: Object.freeze(patches) });
    }
    case "input":
      record(value, ["op", "event"]);
      return Object.freeze({ op: row.op, event: event(row.event) });
    default:
      return reject();
  }
}
