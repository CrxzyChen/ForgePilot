// Isolated presentation component fixture: real pinned font and receiver;
// resource transport, actual host input, allocation bytes and RSS are out of scope.
import { NativeUiSurfaceV2 as Candidate } from '../../studio/electron/renderer/native-ui-surface-v2.ts';
// @ts-expect-error Frozen original supplied by the isolated esbuild runner.
import { NativeUiSurfaceV2 as Original } from 'r16-original-surface';
import { NativeUiPublicationReceiverV2 } from '../../studio/presentation/native-ui-publication-v2.ts';
import { parseNativeUiFontCoverageV2 } from '../../studio/resource-validation/native-ui-font-v2.ts';
import { NATIVE_UI_FONT_V2 } from '../../studio/contracts/native-ui-resources-v2.ts';
import type { NativeUiPresentationResourcesV2 } from '../../studio/electron/renderer/native-ui-resources-v2.ts';
import type { NativeUiNodeV2 } from '../../studio/contracts/native-ui-publication-v2.ts';

const check = (value: unknown, message: string) => { if (!value) throw Error(message); };
const bytes = new Uint8Array(Reflect.get(window, 'styleProbe').font());
const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('');
check(digest === NATIVE_UI_FONT_V2.sha256, 'Exact pinned font');
const face = await new FontFace('StyleFixtureFace', bytes).load(); document.fonts.add(face);
const resources = { family: 'StyleFixtureFace', coverage: parseNativeUiFontCoverageV2(bytes) } as NativeUiPresentationResourcesV2;
const node: NativeUiNodeV2 = { id: 'text', kind: 'label', bounds: { x: 0, y: 0, width: 200, height: 30 }, clipped: { x: 0, y: 0, width: 200, height: 30 },
  visible: true, enabled: true, text: '帧0', text_style: { size: 16, align: 'left' }, image: null };
const css = document.createElement('style'); css.textContent = '.style-alternate{--native-ui2-text:#ff0000}.style-dynamic{--native-ui2-text:#00ff00}'; document.head.appendChild(css);
const parent = document.createElement('div'), other = document.createElement('div');
parent.style.setProperty('--native-ui2-text', '#ffffff'); other.style.setProperty('--native-ui2-text', '#0000ff'); document.body.appendChild(parent); document.body.appendChild(other);
const calls = new WeakMap<Element, { calls: number; unique: number; seen: WeakSet<CSSStyleDeclaration> }>();
const originalStyle = window.getComputedStyle;
window.getComputedStyle = function(...args: Parameters<typeof getComputedStyle>) {
  const value = Reflect.apply(originalStyle, window, args), row = calls.get(args[0]);
  if (row) { row.calls++; if (!row.seen.has(value)) { row.seen.add(value); row.unique++; } }
  return value;
};
function owner(Type: typeof Candidate) {
  const root = document.createElement('div'); root.style.position = 'relative'; parent.appendChild(root);
  calls.set(root, { calls: 0, unique: 0, seen: new WeakSet() });
  const surface = new Type(root, resources), token = 'ui-session:style-' + crypto.randomUUID(), hash = 'a'.repeat(64);
  const receiver = new NativeUiPublicationReceiverV2({ token, documentSha256: hash,
    nodes: [{ id: node.id, kind: node.kind, text_style: node.text_style, image: node.image }], observeWork: false });
  let sequence = 0;
  return { root, surface, update(text: string, dpi: number) {
    const p = receiver.apply({ version: 'native-ui-publication/2', token, documentSha256: hash, sequence, baseSequence: sequence === 0 ? null : sequence-1,
      reset: sequence === 0, updates: [{ ...node, text }], removed: [], order: sequence === 0 ? ['text'] : null, focus: null, diagnostics: [], work: null });
    sequence++; surface.apply(p, receiver, dpi);
    const canvas = root.querySelector('canvas')!;
    return { width: canvas.width, height: canvas.height, pixels: canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data };
  }, close() { surface.dispose(); receiver.close(); root.remove(); } };
}
Object.assign(window, { probe() {
  const rows = [];
  try {
    for (const dpi of [1, 1.5, 2]) {
      const a = owner(Original), b = owner(Candidate); let comparisons = 0;
      const compare = (text: string) => {
        const aa = a.update(text, dpi), bb = b.update(text, dpi);
        check(aa.width === bb.width && aa.height === bb.height && aa.pixels.every((v, i) => v === bb.pixels[i]), 'Exact pixels: '+text+' at '+dpi);
        check(aa.pixels.some((v, i) => i%4 === 3 && v !== 0), 'Nonblank glyph pixels'); comparisons++;
      };
      try {
        for (let i = 0; i < 600; i++) compare('帧'+i);
        const warmed = { original: { calls: calls.get(a.root)!.calls, unique: calls.get(a.root)!.unique }, candidate: { calls: calls.get(b.root)!.calls, unique: calls.get(b.root)!.unique } };
        for (const o of [a, b]) o.root.style.setProperty('--native-ui2-text', '#ffff00'); compare('内联');
        for (const o of [a, b]) { o.root.style.removeProperty('--native-ui2-text'); o.root.className = 'style-alternate'; } compare('类');
        for (const o of [a, b]) o.root.className = 'style-dynamic'; compare('规则前');
        css.sheet!.deleteRule(1); css.sheet!.insertRule('.style-dynamic{--native-ui2-text:#ff00ff}', 1); compare('规则后');
        for (const o of [a, b]) { o.root.className = ''; other.appendChild(o.root); } compare('重挂');
        other.style.setProperty('--native-ui2-text', '#00ffff'); compare('继承');
        for (const o of [a, b]) o.root.remove(); compare('脱离');
        for (const o of [a, b]) parent.appendChild(o.root); compare('再挂');
        rows.push({ dpi, comparisons, warmed });
      } finally { a.close(); b.close(); }
    }
    return { rows, totalComparisons: rows.reduce((sum, r) => sum+r.comparisons, 0), font: digest,
      scope: 'Native style call/object work and exact text canvas bytes. Does not measure total allocation, CSS layout time, host resource delivery or RSS.' };
  } finally { window.getComputedStyle = originalStyle; document.fonts.delete(face); css.remove(); parent.remove(); other.remove(); }
} });
