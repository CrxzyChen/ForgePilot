/** Game presentation only. Layout and input decisions belong to the Rust UI
 * session; this consumer paints its committed logical-pixel geometry. */
type Rect = { x: number; y: number; width: number; height: number };
export type NativeUiNode = {
  id: string;
  kind: 'panel' | 'button' | 'label';
  bounds: Rect;
  clipped: Rect;
  visible: boolean;
  enabled: boolean;
  text: string;
};
type Entry = { node: NativeUiNode; element: HTMLDivElement; bytes: number };
const encoder = new TextEncoder();
function rect(value: unknown): Rect {
  const r = value as Rect;
  if (
    !r ||
    ![r.x, r.y, r.width, r.height].every(
      (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 1e9,
    ) ||
    r.width < 0 ||
    r.height < 0 ||
    Math.abs(r.x + r.width) > 1e9 ||
    Math.abs(r.y + r.height) > 1e9
  )
    throw Error('NATIVE_UI_SURFACE_GEOMETRY');
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}
function nodes(value: unknown, limit: number): NativeUiNode[] {
  if (!Array.isArray(value) || value.length > limit)
    throw Error('NATIVE_UI_SURFACE_CAPACITY');
  const seen = new Set<string>();
  return value.map((raw: NativeUiNode) => {
    if (
      !raw ||
      typeof raw.id !== 'string' ||
      !raw.id ||
      encoder.encode(raw.id).length > 256 ||
      seen.has(raw.id) ||
      !['panel', 'button', 'label'].includes(raw.kind) ||
      typeof raw.text !== 'string' ||
      typeof raw.visible !== 'boolean' ||
      typeof raw.enabled !== 'boolean'
    )
      throw Error('NATIVE_UI_SURFACE_NODE');
    seen.add(raw.id);
    return {
      id: raw.id,
      kind: raw.kind,
      bounds: rect(raw.bounds),
      clipped: rect(raw.clipped),
      text: raw.text,
      visible: raw.visible,
      enabled: raw.enabled,
    };
  });
}
function drawable(node: NativeUiNode) {
  return node.visible && node.clipped.width > 0 && node.clipped.height > 0;
}
function paint(element: HTMLDivElement, node: NativeUiNode) {
  const b = node.bounds,
    c = node.clipped;
  element.className = `native-ui-node native-ui-${node.kind}`;
  element.dataset.uiId = node.id;
  element.setAttribute(
    'role',
    node.kind === 'button' ? 'button' : 'presentation',
  );
  element.setAttribute('aria-disabled', String(!node.enabled));
  element.setAttribute('aria-hidden', String(!drawable(node)));
  element.style.left = `${b.x}px`;
  element.style.top = `${b.y}px`;
  element.style.width = `${b.width}px`;
  element.style.height = `${b.height}px`;
  element.style.visibility = drawable(node) ? 'visible' : 'hidden';
  const inset = [
    Math.max(0, c.y - b.y),
    Math.max(0, b.x + b.width - c.x - c.width),
    Math.max(0, b.y + b.height - c.y - c.height),
    Math.max(0, c.x - b.x),
  ];
  element.style.clipPath = `inset(${inset.map((n) => `${n}px`).join(' ')})`;
  element.textContent = node.text;
}

export class NativeUiSurface {
  readonly #root: HTMLElement;
  #entries = new Map<string, Entry>();
  #bytes = 0;
  #focused: string | null = null;
  #work = { created: 0, updated: 0, deferred: 0, removed: 0 };
  constructor(root: HTMLElement) {
    this.#root = root;
  }
  get work() {
    return { ...this.#work, residentNodes: this.#entries.size };
  }
  setFocus(id: string | null) {
    if (id === this.#focused) return;
    if (this.#focused !== null)
      this.#entries
        .get(this.#focused)
        ?.element.removeAttribute('data-ui-focused');
    if (id !== null)
      this.#entries.get(id)?.element.setAttribute('data-ui-focused', '');
    this.#focused = id;
  }
  replace(value: unknown) {
    const next = nodes(value, 4096);
    const bytes = next.reduce(
      (sum, n) => sum + encoder.encode(n.text).length,
      0,
    );
    if (bytes > 65536) throw Error('NATIVE_UI_SURFACE_TEXT_BUDGET');
    const fragment = this.#root.ownerDocument.createDocumentFragment();
    const entries = new Map<string, Entry>();
    for (const node of next) {
      const element = this.#root.ownerDocument.createElement('div');
      paint(element, node);
      fragment.append(element);
      entries.set(node.id, {
        node,
        element,
        bytes: encoder.encode(node.text).length,
      });
    }
    this.#work.removed += this.#entries.size;
    this.#work.created += entries.size;
    this.#root.replaceChildren(fragment);
    this.#focused = null;
    this.#entries = entries;
    this.#bytes = bytes;
  }
  /** One validated subtree state projection, applied atomically. */
  patchState(value: unknown) {
    this.#apply(nodes(value, 4096));
  }
  patch(value: unknown) {
    const next = nodes(value, 256);
    this.#apply(next);
  }
  /** A full layout revision may touch all nodes but cannot change source order
   * or structure. Validate the complete frame before painting any node. */
  layout(value: unknown) {
    const next = nodes(value, 4096);
    const ids = [...this.#entries.keys()];
    if (
      next.length !== ids.length ||
      next.some((node, i) => node.id !== ids[i])
    )
      throw Error('NATIVE_UI_SURFACE_STRUCTURE');
    this.#apply(next);
  }
  #apply(next: NativeUiNode[]) {
    let bytes = this.#bytes;
    for (const node of next) {
      const old = this.#entries.get(node.id);
      if (!old || old.node.kind !== node.kind)
        throw Error('NATIVE_UI_SURFACE_STRUCTURE');
      bytes += encoder.encode(node.text).length - old.bytes;
    }
    if (bytes > 65536) throw Error('NATIVE_UI_SURFACE_TEXT_BUDGET');
    for (const node of next) {
      const entry = this.#entries.get(node.id)!;
      if (JSON.stringify(entry.node) === JSON.stringify(node)) continue;
      if (drawable(entry.node) || drawable(node)) {
        paint(entry.element, node);
        this.#work.updated++;
      } else {
        this.#work.deferred++;
      }
      entry.node = node;
      entry.bytes = encoder.encode(node.text).length;
    }
    this.#bytes = bytes;
  }
  dispose() {
    this.#focused = null;
    this.#work.removed += this.#entries.size;
    this.#entries.clear();
    this.#bytes = 0;
    this.#root.replaceChildren();
  }
}
