import { createHash } from "node:crypto";
import { ProjectError } from "../contracts/project.ts";
import {nativeUiStyles} from '../resource-validation/native-ui-styles.ts';
import type { NativeUiNodeDescriptorV2, NativeUiPaintSelection } from "../contracts/native-ui-publication-v2.ts";
import {
  copyNativeUiNodeDescriptorsV2,
  nativeUiHashV2,
  nativeUiTokenV2,
  validateNativeUiPaintSelection,
} from "../resource-validation/native-ui-publication-v2.ts";

export type NativeUiLayoutSourceV2 = Readonly<{
  sha256: string;
  bytes: number;
  wireSha256: string;
  wireBytes: number;
  nodes: readonly NativeUiNodeDescriptorV2[];
}>;
export type NativeUiPreparedOpenV2 = Readonly<{ frame: string; bytes: number }>;
const sources = new WeakMap<object, string>();
const packets = new WeakSet<object>();
const invalid = () =>
  new ProjectError(
    "NATIVE_UI_SOURCE_INVALID",
    "Expected bounded document2 source with verified exact UTF-8 identity.",
  );

/** Cold layout-source preparation only. Rust independently admits exact source
 * grammar/topology/geometry. This does not admit font/image resources or catalog5. */
export function prepareNativeUiLayoutSourceV2(
  text: string,
  expectedSha256: string,
): NativeUiLayoutSourceV2 {
  nativeUiHashV2(expectedSha256);
  if (typeof text !== "string" || text.length > 4194304 || /\p{Cs}/u.test(text))
    throw invalid();
  const bytes = Buffer.byteLength(text);
  if (
    bytes > 4194304 ||
    createHash("sha256").update(text, "utf8").digest("hex") !== expectedSha256
  )
    throw invalid();
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (!document || typeof document !== "object" || Array.isArray(document))
    throw invalid();
  const row = document as Record<string, unknown>;
  if (
    row.version !== "native-ui-document/2" ||
    !Array.isArray(row.nodes) ||
    row.nodes.length > 4096
  )
    throw invalid();
  const styles=nativeUiStyles(row);
  const descriptors = row.nodes.map((n) => {
    if (!n || typeof n !== "object" || Array.isArray(n)) throw invalid();
    if(n.style!=null&&(typeof n.style!=='string'||!styles.has(n.style)))throw invalid();
    return { id: n.id, kind: n.kind, text_style: n.text_style, image: n.image,...(n.style!=null?{style:styles.get(n.style)}:{}) };
  });
  // JSON Lines permits no literal newlines inside a frame. Remove only JSON
  // whitespace outside string tokens: duplicate fields, number spelling and
  // all string escapes survive independent Rust admission. Never parse/stringify
  // the document here, since that would silently remove duplicate fields.
  const wire = text.replace(/"(?:\\.|[^"\\])*"|[ \t\r\n]+/gu, (token) =>
    token.startsWith('"') ? token : "",
  );
  const source = Object.freeze({
    sha256: expectedSha256,
    bytes,
    wireSha256: createHash("sha256").update(wire, "utf8").digest("hex"),
    wireBytes: Buffer.byteLength(wire),
    nodes: copyNativeUiNodeDescriptorsV2(descriptors),
  });
  if (new Set(source.nodes.map((n) => n.id)).size !== source.nodes.length)
    throw invalid();
  sources.set(source, wire);
  return source;
}

export function prepareNativeUiOpenV2(
  source: NativeUiLayoutSourceV2,
  session: string,
  viewport: readonly [number, number],
  observeWork: boolean,
  presentation?: NativeUiPaintSelection,
): NativeUiPreparedOpenV2 {
  validateNativeUiPaintSelection(presentation);
  const text = sources.get(source);
  if (text === undefined) throw invalid();
  nativeUiTokenV2(session);
  if (
    !session.startsWith("ui-session:") ||
    session.length <= 11 ||
    typeof observeWork !== "boolean" ||
    !Array.isArray(viewport) ||
    viewport.length !== 2 ||
    viewport.some(
      (v) => typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e9,
    )
  )
    throw invalid();
  // Embed the compiler-owned token-preserving JSON value. Original and wire
  // byte identities are separate; publication binds the admitted original source.
  const frame = `{"protocol":"native-ui-session/2","command":{"op":"${presentation === 'native-ui-project-paint/1' ? 'open_project' : 'open'}","session":${JSON.stringify(session)},"document":${text},"viewport":${JSON.stringify(viewport)},"observe_work":${observeWork}${presentation ? `,"presentation":${JSON.stringify(presentation)}` : ""}}}\n`;
  const packet = Object.freeze({ frame, bytes: Buffer.byteLength(frame) });
  if (packet.bytes > 8388608) throw invalid();
  packets.add(packet);
  return packet;
}

export function readPreparedNativeUiOpenV2(
  value: unknown,
): NativeUiPreparedOpenV2 {
  if (!value || typeof value !== "object" || !packets.has(value))
    throw new ProjectError(
      "NATIVE_CLIENT_REQUEST",
      "Unrecognized prepared UI request.",
    );
  return value as NativeUiPreparedOpenV2;
}
