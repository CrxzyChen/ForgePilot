import type {
  NativeUiStateDocument,
  Key,
} from "../contracts/compiled-project.ts";
import descriptor from "../../schemas/native-ui-state-component.json" with { type: "json" };
import { ProjectError } from "../contracts/project.ts";
type Component = [Key, { component_type?: string | null; value: unknown }];
const address = (key: Key) => `${key.object}\0${key.component}`;
function invalid(message: string): never {
  throw new ProjectError("NATIVE_UI_STATE_INVALID", message);
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    invalid("Expected object.");
  return value as Record<string, unknown>;
}
function exact(value: unknown, keys: string[]): Record<string, unknown> {
  const object = record(value);
  if (
    Object.keys(object).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(object, key))
  )
    invalid("Unexpected UI state fields.");
  return object;
}
function semantic(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 256 ||
    !/^[a-zA-Z0-9_./-]+:[a-zA-Z0-9_:./-]+$/u.test(value)
  )
    invalid("Expected semantic component identity.");
  return value;
}

/** Cold compiler pass over actual source nodes; never trust authored byte totals. */
export function compileNativeUiStateDocument(
  id: string,
  nodes: unknown[],
  raw: unknown,
  sourceVersion:
    "native-ui-document/1" | "native-ui-document/2" = "native-ui-document/1",
): NativeUiStateDocument {
  if (
    sourceVersion !== "native-ui-document/1" &&
    sourceVersion !== "native-ui-document/2"
  )
    invalid("Unsupported UI source version.");
  const kinds =
    sourceVersion === "native-ui-document/2"
      ? ["panel", "button", "label", "image"]
      : ["panel", "button", "label"];
  if (!Array.isArray(raw) || raw.length > 4096 || nodes.length > 4096)
    invalid("UI binding capacity exceeded.");
  const declared = new Map<string, { text: string; kind: string }>();
  let staticTextBytes = 0;
  for (const input of nodes) {
    const node = record(input);
    if (
      typeof node.id !== "string" ||
      !node.id ||
      Buffer.byteLength(node.id) > 256 ||
      /\p{Cc}/u.test(node.id) ||
      declared.has(node.id) ||
      !kinds.includes(String(node.kind)) ||
      typeof node.text !== "string" ||
      ((node.kind === "panel" || node.kind === "image") && node.text !== "")
    )
      invalid("Invalid UI source node.");
    declared.set(node.id, { text: node.text, kind: String(node.kind) });
    staticTextBytes += Buffer.byteLength(node.text);
  }
  if (staticTextBytes > 65536)
    invalid("UI source text exceeds document budget.");
  const bound = new Set<string>();
  let reserved = staticTextBytes;
  const bindings = raw.map((value) => {
    const binding = exact(value, ["node", "key", "maxTextBytes"]);
    const node =
      typeof binding.node === "string" ? declared.get(binding.node) : undefined;
    if (
      !node ||
      typeof binding.node !== "string" ||
      bound.has(binding.node) ||
      !Number.isSafeInteger(binding.maxTextBytes) ||
      (binding.maxTextBytes as number) < 0 ||
      (binding.maxTextBytes as number) > 65536 ||
      ((node.kind === "panel" || node.kind === "image") &&
        binding.maxTextBytes !== 0) ||
      Buffer.byteLength(node.text) > (binding.maxTextBytes as number)
    )
      invalid("Invalid node text reservation.");
    const key = exact(binding.key, ["object", "component"]);
    const initial = Buffer.byteLength(node.text);
    staticTextBytes -= initial;
    reserved += (binding.maxTextBytes as number) - initial;
    if (reserved > 65536)
      invalid("UI text reservations exceed document budget.");
    bound.add(binding.node);
    return {
      node: binding.node,
      key: { object: semantic(key.object), component: semantic(key.component) },
      maxTextBytes: binding.maxTextBytes as number,
    };
  });
  return { id, staticTextBytes, bindings };
}

/** Install immutable compiler-owned reservations; ordinary guest writes retain their permissions. */
export function installNativeUiStateSchema(
  registry: Record<string, unknown>,
  documents: NativeUiStateDocument[],
  components: Component[],
) {
  if (
    registry.schemaVersion !== "native-registry/2" ||
    !Array.isArray(registry.components) ||
    "uiBindings" in registry ||
    registry.components.some((item) => record(item).type === "ui:state")
  )
    invalid(
      "UI state requires the object-state registry and cannot override its engine schema.",
    );
  const limits = new Map<string, number>();
  for (const document of documents)
    for (const binding of document.bindings) {
      const key = address(binding.key);
      limits.set(
        key,
        Math.min(limits.get(key) ?? binding.maxTextBytes, binding.maxTextBytes),
      );
    }
  const seen = new Set<string>();
  for (const [key, component] of components) {
    const id = address(key),
      limit = limits.get(id);
    if (component.component_type !== "ui:state" && limit === undefined)
      continue;
    if (
      component.component_type !== "ui:state" ||
      limit === undefined ||
      seen.has(id)
    )
      invalid("UI binding must identify one declared UI state component.");
    const value = exact(component.value, [
      "schemaVersion",
      "text",
      "visible",
      "enabled",
    ]);
    if (
      value.schemaVersion !== "native-ui-state/1" ||
      typeof value.text !== "string" ||
      Buffer.byteLength(value.text) > limit ||
      typeof value.visible !== "boolean" ||
      typeof value.enabled !== "boolean"
    )
      invalid("Invalid initial UI state or text budget.");
    seen.add(id);
  }
  if (seen.size !== limits.size)
    invalid("UI binding refers to a missing component.");
  return {
    ...registry,
    schemaVersion: "native-registry/3",
    uiBindings: documents,
    components: [...registry.components, structuredClone(descriptor)],
  };
}
